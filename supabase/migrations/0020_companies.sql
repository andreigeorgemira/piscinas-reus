-- Many companies in one database: the expand step.
--
-- Until now the schema assumed one business: one settings row, one reference
-- sequence, one set of clients, quotes and price books. This migration gives
-- every business row an owner -- a company -- and moves everything that was
-- already here into the first one, made from the existing settings.
--
-- It is the expand half of an expand / contract change and leaves behaviour
-- as it was:
--
--   * Policies are untouched. is_admin() still decides who is staff; 0021
--     replaces it with membership of the row's company.
--   * Top-level tables get a TEMPORARY column default of the first company,
--     so code that inserts without naming a company keeps working until
--     every writer passes one. 0021 drops those defaults.
--   * profiles.role and company_settings.id stay; a later contract migration
--     removes them once nothing reads them.
--
-- What it adds that holds from now on:
--
--   * company_id on every business table, required, and immutable once set.
--   * Composite foreign keys (child.parent_id, child.company_id) ->
--     parent(id, company_id). A plain foreign key is checked without RLS, so
--     without these a row of one company could point at a row of another --
--     and quote_by_token, which runs as definer, would then print the other
--     company's client on a public link.
--   * Child rows (quote lines and groups, price book groups and lines) take
--     their company from their parent in a trigger; callers never name it.
--   * Uniques that were global become per company: two companies may each
--     have a client with the same email, a book called "Tarifa general" and
--     a quote Q-2026-0001. A global unique would also tell one company that a
--     value exists in another.
--   * References are numbered per company.
--
-- Safe on a populated database: every new column is added nullable,
-- backfilled, then made required; the backfill is one UPDATE per table, which
-- is fine at this size.

-- ---------------------------------------------------------------------------
-- Companies and who works in them
-- ---------------------------------------------------------------------------

create type public.company_role as enum ('owner', 'admin', 'staff');

comment on type public.company_role is
  'owner: everything, including the team and closing the company. admin: everything but ownership. staff: the daily work (quotes, clients, price books), not Ajustes nor the team.';

-- The company itself carries no name: its trade name and every other detail
-- printed on a quote live in company_settings, one row per company, so there
-- is one place to change them.
create table public.companies (
  id         uuid primary key default gen_random_uuid(),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

comment on table public.companies is
  'A business using the product. Owns every client, quote, project and price book; named by its company_settings row.';

create table public.company_members (
  company_id uuid not null references public.companies (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       public.company_role not null default 'staff',
  created_at timestamptz not null default now(),
  primary key (company_id, user_id)
);

create index company_members_user_idx on public.company_members (user_id);

comment on table public.company_members is
  'Who works in which company, and as what. A person may work in several companies.';

-- Read-only to signed-in users, and only their own rows; every write goes
-- through the service role or a definer function that checks the caller.
alter table public.companies enable row level security;
alter table public.company_members enable row level security;

revoke all on public.companies, public.company_members from public, anon, authenticated;
grant select on public.companies, public.company_members to authenticated;
grant all on public.companies, public.company_members to service_role;

create policy company_members_select_own on public.company_members
  for select to authenticated
  using (user_id = (select auth.uid()));

create policy companies_select_member on public.companies
  for select to authenticated
  using (
    exists (
      select 1
      from public.company_members m
      where m.company_id = companies.id
        and m.user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- The first company, from what is already here
-- ---------------------------------------------------------------------------

insert into public.companies default values;

-- Every current admin works in it. The earliest becomes its owner, the rest
-- admins: they could already change Ajustes, and nothing they could do
-- yesterday is taken away. Idempotent, so a later migration can run it again
-- for anyone promoted between this one and the switch to memberships.
insert into public.company_members (company_id, user_id, role)
select c.id,
       p.id,
       case when row_number() over (order by p.created_at, p.id) = 1
            then 'owner'::public.company_role
            else 'admin'::public.company_role
       end
from public.profiles p
cross join (select id from public.companies order by created_at, id limit 1) c
where p.role = 'admin'
on conflict (company_id, user_id) do nothing;

do $$
begin
  if exists (select 1 from public.clients) and not exists (select 1 from public.company_members) then
    raise warning 'No admin profile found: the first company has no members. Add its owner by hand.';
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- company_id on every business table
-- ---------------------------------------------------------------------------

do $$
declare
  v_company uuid := (select id from public.companies order by created_at, id limit 1);
  v_table   text;
begin
  -- Writing company_id is bookkeeping, not an edit: the "last changed" stamp
  -- of every quote and of the settings must survive it.
  alter table public.quotes disable trigger quotes_touch_updated_at;
  alter table public.company_settings disable trigger company_settings_touch_updated_at;

  -- Top level: owned directly. Restrict, so a company with data cannot be
  -- deleted by accident; the temporary default keeps old inserts working.
  foreach v_table in array array['clients', 'projects', 'quotes', 'price_books', 'leads'] loop
    execute format('alter table public.%I add column company_id uuid references public.companies (id) on delete restrict', v_table);
    execute format('update public.%I set company_id = %L', v_table, v_company);
    execute format('alter table public.%I alter column company_id set not null', v_table);
    execute format('alter table public.%I alter column company_id set default %L', v_table, v_company);
  end loop;

  -- Children: owned through their parent. No default -- inherit_company_id()
  -- below fills it in before the row is checked.
  --
  -- The status guards of 0009 and 0019 refuse every update to the lines of a
  -- quote that is no longer a draft, and the backfill is such an update. It
  -- changes nothing the guards protect, so they are paused for it alone and
  -- switched back on before the block ends, inside the same transaction.
  alter table public.quote_items disable trigger quote_items_guard_status;
  alter table public.quote_groups disable trigger quote_groups_guard_status;

  foreach v_table in array array['quote_items', 'quote_groups', 'price_book_groups', 'price_book_items'] loop
    execute format('alter table public.%I add column company_id uuid references public.companies (id) on delete restrict', v_table);
    execute format('update public.%I set company_id = %L', v_table, v_company);
    execute format('alter table public.%I alter column company_id set not null', v_table);
  end loop;

  alter table public.quote_items enable trigger quote_items_guard_status;
  alter table public.quote_groups enable trigger quote_groups_guard_status;

  -- Bookkeeping that belongs to the company and goes with it.
  foreach v_table in array array['company_settings', 'reference_counters'] loop
    execute format('alter table public.%I add column company_id uuid references public.companies (id) on delete cascade', v_table);
    execute format('update public.%I set company_id = %L', v_table, v_company);
    execute format('alter table public.%I alter column company_id set not null', v_table);
  end loop;

  alter table public.quotes enable trigger quotes_touch_updated_at;
  alter table public.company_settings enable trigger company_settings_touch_updated_at;
end
$$;

-- ---------------------------------------------------------------------------
-- A row never changes company
-- ---------------------------------------------------------------------------

-- Moving a quote would move its lines, its letterhead and its numbering with
-- it; moving a client would orphan its quotes. Nothing in the product moves
-- rows between companies, so the schema refuses it outright, for every role.
create function public.keep_company_id()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.company_id is distinct from old.company_id then
    raise exception 'A % row cannot move to another company', tg_table_name
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.keep_company_id() from public, anon, authenticated;

do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'clients', 'projects', 'quotes', 'price_books', 'leads',
    'quote_items', 'quote_groups', 'price_book_groups', 'price_book_items',
    'company_settings', 'reference_counters'
  ] loop
    execute format(
      'create trigger %I before update of company_id on public.%I for each row execute function public.keep_company_id()',
      v_table || '_keep_company', v_table
    );
  end loop;
end
$$;

-- ---------------------------------------------------------------------------
-- Children take the company of their parent
-- ---------------------------------------------------------------------------

-- Security invoker on purpose: the parent is read with the caller's own
-- rights. When the caller cannot see it -- another company's, or none at all
-- -- the row is left as sent: Row Level Security is checked before any
-- constraint, so an outsider is refused by policy (42501), and a parent that
-- does not exist still fails the guard, the NOT NULL or the composite foreign
-- key. Either way the answer is the same for "someone else's" and "nobody's",
-- so it says nothing about another company's rows.
create function public.inherit_company_id()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_company uuid;
begin
  if tg_table_name in ('quote_items', 'quote_groups') then
    select q.company_id into v_company from public.quotes q where q.id = new.quote_id;
  elsif tg_table_name in ('price_book_groups', 'price_book_items') then
    select b.company_id into v_company from public.price_books b where b.id = new.price_book_id;
  else
    raise exception 'inherit_company_id() does not know %', tg_table_name;
  end if;

  -- Whatever the caller sent is overwritten: the parent decides.
  if v_company is not null then
    new.company_id := v_company;
  end if;
  return new;
end;
$$;

revoke all on function public.inherit_company_id() from public, anon, authenticated;

-- BEFORE triggers fire in name order, so on quote lines and groups the status
-- guards (`..._guard_status`) run first. They do not read company_id.
create trigger quote_items_inherit_company before insert on public.quote_items
  for each row execute function public.inherit_company_id();
create trigger quote_groups_inherit_company before insert on public.quote_groups
  for each row execute function public.inherit_company_id();
create trigger price_book_groups_inherit_company before insert on public.price_book_groups
  for each row execute function public.inherit_company_id();
create trigger price_book_items_inherit_company before insert on public.price_book_items
  for each row execute function public.inherit_company_id();

-- ---------------------------------------------------------------------------
-- Foreign keys that keep a row inside its company
-- ---------------------------------------------------------------------------

-- The targets: (id, company_id) is unique because id alone is.
alter table public.clients          add constraint clients_id_company_key          unique (id, company_id);
alter table public.projects         add constraint projects_id_company_key         unique (id, company_id);
alter table public.quotes           add constraint quotes_id_company_key           unique (id, company_id);
alter table public.price_books      add constraint price_books_id_company_key      unique (id, company_id);
alter table public.price_book_items add constraint price_book_items_id_company_key unique (id, company_id);

-- Each old single-column key is replaced under the SAME name, so PostgREST
-- still finds exactly one relationship between each pair of tables (two
-- would make every embed ambiguous) and nothing that names a key breaks.
alter table public.projects drop constraint projects_client_id_fkey;
alter table public.projects add constraint projects_client_id_fkey
  foreign key (client_id, company_id) references public.clients (id, company_id) on delete restrict;

alter table public.quotes drop constraint quotes_client_id_fkey;
alter table public.quotes add constraint quotes_client_id_fkey
  foreign key (client_id, company_id) references public.clients (id, company_id) on delete restrict;

alter table public.quotes drop constraint quotes_project_id_fkey;
alter table public.quotes add constraint quotes_project_id_fkey
  foreign key (project_id, company_id) references public.projects (id, company_id)
  on delete set null (project_id);

alter table public.quote_items drop constraint quote_items_quote_id_fkey;
alter table public.quote_items add constraint quote_items_quote_id_fkey
  foreign key (quote_id, company_id) references public.quotes (id, company_id) on delete cascade;

alter table public.quote_items drop constraint quote_items_price_book_item_id_fkey;
alter table public.quote_items add constraint quote_items_price_book_item_id_fkey
  foreign key (price_book_item_id, company_id) references public.price_book_items (id, company_id)
  on delete set null (price_book_item_id);

alter table public.quote_groups drop constraint quote_groups_quote_id_fkey;
alter table public.quote_groups add constraint quote_groups_quote_id_fkey
  foreign key (quote_id, company_id) references public.quotes (id, company_id) on delete cascade;

alter table public.price_book_groups drop constraint price_book_groups_price_book_id_fkey;
alter table public.price_book_groups add constraint price_book_groups_price_book_id_fkey
  foreign key (price_book_id, company_id) references public.price_books (id, company_id) on delete cascade;

alter table public.price_book_items drop constraint price_book_items_price_book_id_fkey;
alter table public.price_book_items add constraint price_book_items_price_book_id_fkey
  foreign key (price_book_id, company_id) references public.price_books (id, company_id) on delete cascade;

alter table public.leads drop constraint leads_client_id_fkey;
alter table public.leads add constraint leads_client_id_fkey
  foreign key (client_id, company_id) references public.clients (id, company_id)
  on delete set null (client_id);

-- ---------------------------------------------------------------------------
-- Unique within a company, not across companies
-- ---------------------------------------------------------------------------

alter table public.clients drop constraint clients_email_key;
alter table public.clients add constraint clients_company_email_key unique (company_id, email);

alter table public.clients drop constraint clients_user_id_key;
alter table public.clients add constraint clients_company_user_key unique (company_id, user_id);

alter table public.quotes drop constraint quotes_reference_key;
alter table public.quotes add constraint quotes_company_reference_key unique (company_id, reference);

alter table public.projects drop constraint projects_reference_key;
alter table public.projects add constraint projects_company_reference_key unique (company_id, reference);

alter table public.price_books drop constraint price_books_name_key;
alter table public.price_books add constraint price_books_company_name_key unique (company_id, name);

-- quotes.access_token stays globally unique: the token is the credential.

-- The lists every screen opens with.
create index quotes_company_status_idx on public.quotes (company_id, status, created_at desc);
create index clients_company_name_idx on public.clients (company_id, full_name);
create index leads_company_idx on public.leads (company_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Settings: one row per company
-- ---------------------------------------------------------------------------

alter table public.company_settings drop constraint company_settings_pkey;
alter table public.company_settings add primary key (company_id);

-- The product serves any trade; a new company names itself.
alter table public.company_settings alter column trade_name drop default;

comment on table public.company_settings is
  'The issuer of every quote of one company: legal and contact details, default VAT rate, document footer. One row per company.';
comment on column public.company_settings.id is
  'Left over from the single-company schema, where it made the table one row. No longer a key; dropped once nothing reads it.';

-- The letterhead of one company. Internal: quote_by_token calls it as definer.
drop function public.company_letterhead();

create function public.company_letterhead(p_company uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'trade_name',   s.trade_name,
    'tagline',      s.tagline,
    'legal_name',   s.legal_name,
    'tax_id',       s.tax_id,
    'address',      s.address,
    'postal_code',  s.postal_code,
    'city',         s.city,
    'province',     s.province,
    'phone',        s.phone,
    'email',        s.email,
    'website',      s.website,
    'quote_footer', s.quote_footer
  )
  from public.company_settings s
  where s.company_id = p_company;
$$;

revoke all on function public.company_letterhead(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- References: one sequence per company, prefix and year
-- ---------------------------------------------------------------------------

alter table public.reference_counters drop constraint reference_counters_pkey;
alter table public.reference_counters add primary key (company_id, prefix, year);

-- A column default cannot read another column of the row, so the reference
-- moves from a default to a BEFORE INSERT trigger, which can read company_id.
alter table public.quotes alter column reference drop default;
alter table public.projects alter column reference drop default;

drop function public.next_reference(text);

-- The same allocation as 0015, scoped to a company. Still security invoker,
-- with the same rule: staff of the API, or a definer function already running
-- on the caller's behalf.
create function public.next_reference(p_company uuid, p_prefix text)
returns text
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_year  integer := extract(year from now())::integer;
  v_value integer;
begin
  if not (public.is_admin() or current_user not in ('anon', 'authenticated')) then
    raise exception 'Only staff may allocate references'
      using errcode = '42501';
  end if;

  insert into public.reference_counters (company_id, prefix, year, last_value)
  values (p_company, p_prefix, v_year, 1)
  on conflict (company_id, prefix, year)
    do update set last_value = public.reference_counters.last_value + 1
  returning last_value into v_value;

  return p_prefix || '-' || v_year || '-' || lpad(v_value::text, 4, '0');
end;
$$;

revoke all on function public.next_reference(uuid, text) from public, anon, authenticated;
grant execute on function public.next_reference(uuid, text) to authenticated;

-- A reference the caller supplies is kept, as the default used to allow.
create function public.assign_reference()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.reference is null then
    new.reference := public.next_reference(new.company_id, tg_argv[0]);
  end if;
  return new;
end;
$$;

revoke all on function public.assign_reference() from public, anon, authenticated;

create trigger quotes_assign_reference before insert on public.quotes
  for each row execute function public.assign_reference('Q');
create trigger projects_assign_reference before insert on public.projects
  for each row execute function public.assign_reference('P');

-- ---------------------------------------------------------------------------
-- Functions that write rows, taught where the rows belong
-- ---------------------------------------------------------------------------

-- An accepted quote opens its project in the quote's company. The body 0016
-- left, with company_id added to the insert.
CREATE OR REPLACE FUNCTION public.set_quote_status(p_quote_id uuid, p_status quote_status)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_quote   public.quotes;
  v_project public.projects;
begin
  select * into v_quote
  from public.quotes
  where id = p_quote_id
  for update;

  if not found then
    raise exception 'Quote % does not exist.', p_quote_id using errcode = 'P0001';
  end if;

  if v_quote.status = p_status then
    select * into v_project from public.projects where id = v_quote.project_id;
    return v_project.reference;
  end if;

  if not (
    p_status = 'draft'
    or (v_quote.status = 'draft' and p_status = 'sent')
    or (v_quote.status = 'sent' and p_status in ('accepted', 'rejected'))
  ) then
    raise exception 'A quote cannot go from % to %.', v_quote.status, p_status
      using errcode = 'P0001';
  end if;

  if p_status = 'accepted' and v_quote.client_id is null then
    raise exception 'Quote % has no client and cannot be accepted.', p_quote_id
      using errcode = 'P0001';
  end if;

  if p_status = 'draft' then
    update public.quotes
    set status            = 'draft',
        sent_at           = null,
        responded_at      = null,
        access_token      = public.new_access_token(),
        signed_name       = null,
        signed_at         = null,
        signed_user_agent = null,
        signature_image   = null,
        rejection_reason  = null
    where id = p_quote_id;

    -- After the status, not before: quote_items_guard_status (0009, restated in
    -- 0011) lets any write through on a draft, and refuses this one on a quote
    -- that is still accepted or rejected.
    update public.quote_items
    set client_selected = false
    where quote_id = p_quote_id
      and client_selected;

  elsif p_status = 'sent' then
    update public.quotes
    set status       = 'sent',
        sent_at      = now(),
        responded_at = null
    where id = p_quote_id;

  else
    update public.quotes
    set status       = p_status,
        responded_at = now()
    where id = p_quote_id;

    if p_status = 'accepted' and v_quote.project_id is null then
      insert into public.projects (company_id, client_id, name, start_date_planned, address)
      select v_quote.company_id,
             v_quote.client_id,
             v_quote.title,
             v_quote.start_date_planned,
             c.address
      from public.clients c
      where c.id = v_quote.client_id
      returning * into v_project;

      update public.quotes set project_id = v_project.id where id = p_quote_id;
    end if;
  end if;

  if v_project.id is null and v_quote.project_id is not null then
    select * into v_project from public.projects where id = v_quote.project_id;
  end if;

  return v_project.reference;
end;
$function$;

-- The public link prints the letterhead of the company the quote belongs to.
-- The body 0019 left, with the company passed to company_letterhead.
CREATE OR REPLACE FUNCTION public.quote_by_token(p_token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select jsonb_build_object(
    'id', q.id,
    'reference', q.reference,
    'title', q.title,
    'status', q.status,
    'start_date_planned', q.start_date_planned,
    'valid_until', q.valid_until,
    'client_notes', q.client_notes,
    'sent_at', q.sent_at,
    'responded_at', q.responded_at,
    'signed_name', q.signed_name,
    'signed_at', q.signed_at,
    'rejection_reason', q.rejection_reason,
    'vat_rate', q.vat_rate,
    'company', public.company_letterhead(q.company_id),
    'client', case when c.id is null then null else jsonb_build_object(
      'full_name', c.full_name,
      'email', c.email,
      'address', c.address,
      'city', c.city,
      'postal_code', c.postal_code
    ) end,
    'groups', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', x.group_name,
        'display', x.display,
        'subtotal', x.subtotal
      ) order by x.placed nulls last, x.first_position, x.first_created)
      from (
        select
          i.group_name,
          coalesce(g.display, 'detailed') as display,
          sum(public.quote_item_total(i.quantity, i.unit_price, i.discount_pct))::numeric(12,2)
            as subtotal,
          g.position as placed,
          min(i.position) as first_position,
          min(i.created_at) as first_created
        from public.quote_items i
        left join public.quote_groups g
          on g.quote_id = i.quote_id and g.name = i.group_name
        where i.quote_id = q.id
          and not i.is_recommended
        group by i.group_name, g.display, g.position
      ) x
    ), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id,
        'group_name', i.group_name,
        'name', i.name,
        'description', i.description,
        'unit', i.unit,
        'quantity', i.quantity,
        'unit_price', case when hidden.yes then null else i.unit_price end,
        'discount_pct', case when hidden.yes then null else i.discount_pct end,
        'is_recommended', i.is_recommended,
        'client_selected', i.client_selected,
        'line_total', case when hidden.yes then null
                           else public.quote_item_total(i.quantity, i.unit_price, i.discount_pct) end
      ) order by i.position, i.created_at)
      from public.quote_items i
      left join public.quote_groups g
        on g.quote_id = i.quote_id and g.name = i.group_name
      cross join lateral (
        select (not i.is_recommended and coalesce(g.display, 'detailed') <> 'detailed') as yes
      ) hidden
      where i.quote_id = q.id
        -- A group shown as a total only sends its total and nothing of its lines.
        and not (not i.is_recommended and coalesce(g.display, 'detailed') = 'total_only')
    ), '[]'::jsonb),
    'totals', jsonb_build_object(
      'base_total', t.base_total,
      'recommended_total', t.recommended_total,
      'selected_extras_total', t.selected_extras_total,
      'grand_total', t.grand_total,
      'vat_total', public.vat_amount(t.grand_total, q.vat_rate)::numeric(12,2),
      'total_with_vat', (t.grand_total + public.vat_amount(t.grand_total, q.vat_rate))::numeric(12,2)
    )
  )
  from public.quotes q
  left join public.clients c on c.id = q.client_id
  cross join lateral (
    select
      coalesce(sum(public.quote_item_total(i.quantity, i.unit_price, i.discount_pct))
               filter (where not i.is_recommended), 0)::numeric(12,2) as base_total,
      coalesce(sum(public.quote_item_total(i.quantity, i.unit_price, i.discount_pct))
               filter (where i.is_recommended), 0)::numeric(12,2) as recommended_total,
      coalesce(sum(public.quote_item_total(i.quantity, i.unit_price, i.discount_pct))
               filter (where i.is_recommended and i.client_selected), 0)::numeric(12,2)
               as selected_extras_total,
      (coalesce(sum(public.quote_item_total(i.quantity, i.unit_price, i.discount_pct))
                filter (where not i.is_recommended), 0)
       + coalesce(sum(public.quote_item_total(i.quantity, i.unit_price, i.discount_pct))
                filter (where i.is_recommended and i.client_selected), 0)
      )::numeric(12,2) as grand_total
    from public.quote_items i
    where i.quote_id = q.id
  ) t
  where q.access_token = p_token
    and q.status <> 'draft';
$function$;

-- clients.email is unique per company now, so the conflict target names both
-- columns. The update may match one record per company, which `update ...
-- returning into` would refuse with "more than one row", so the row count is
-- read instead. Self-registration still lands in the first company through
-- the temporary column default; 0021 replaces this function.
CREATE OR REPLACE FUNCTION public.handle_confirmed_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_linked    integer;
  v_name      text;
  v_role      user_role;
begin
  if new.email_confirmed_at is null then
    return new;
  end if;

  v_name := coalesce(
    nullif(new.raw_user_meta_data ->> 'full_name', ''),
    split_part(new.email, '@', 1)
  );

  insert into public.profiles (id, role, full_name)
  values (new.id, 'client', v_name)
  on conflict (id) do nothing;

  -- Already staff: nothing to link and nothing to create.
  select role into v_role from public.profiles where id = new.id;
  if v_role = 'admin' then
    return new;
  end if;

  -- Adopt a record staff created while quoting this address. clients.email
  -- is citext, so this comparison is already case-insensitive.
  update public.clients
     set user_id = new.id
   where email = new.email::citext
     and user_id is null;
  get diagnostics v_linked = row_count;

  -- Otherwise this is a first-time visitor registering on their own.
  if v_linked = 0 then
    insert into public.clients (email, full_name, user_id)
    values (new.email::citext, v_name, new.id)
    on conflict (company_id, email) do nothing;
  end if;

  return new;
end;
$function$;

-- PostgREST reads relationships from the catalogue; the keys above changed.
notify pgrst, 'reload schema';
