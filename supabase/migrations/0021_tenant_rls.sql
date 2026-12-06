-- Row Level Security by company: the switch.
--
-- 0020 gave every row a company. This migration makes the company the unit of
-- authorization: a person reads and writes the rows of the companies they
-- work in (public.company_members), and nothing of any other. is_admin() --
-- "is this person staff of THE company" -- no longer decides anything; its
-- policies are replaced one for one.
--
-- RLS is still the boundary, as README.md says. The application filters by
-- the active company for display (src/lib/auth/require-staff.ts), but a query
-- that forgot to would only see more of the caller's own companies, never
-- anyone else's.
--
-- Also here:
--   * the temporary column defaults of 0020 go: every writer names its company;
--   * clients see the quotes of every company that quotes them, each with
--     that company's name, instead of one client record per account;
--   * the status guards stop reporting the state of other companies' quotes;
--   * confirming an account links the records companies made for that address
--     and creates none: no company owns a person who signed up on their own;
--   * a person changes their own name and phone, and nothing else of their
--     profile;
--   * the anonymous lead insert closes: a lead must belong to a company, and
--     nothing in the product collects them yet.

-- ---------------------------------------------------------------------------
-- Who works where
-- ---------------------------------------------------------------------------

-- The companies the signed-in caller works in. Security definer so policies
-- on company_members itself, and policies of other tables, can call it
-- without recursing through company_members' own RLS. `(select auth.uid())`
-- is evaluated once per statement.
create function public.member_company_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select m.company_id
  from public.company_members m
  where m.user_id = (select auth.uid());
$$;

comment on function public.member_company_ids() is
  'The companies the signed-in caller works in. Every company-scoped policy reads it.';

-- Whether the caller works in a company with one of the given roles.
create function public.has_company_role(p_company uuid, p_roles public.company_role[])
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.company_members m
    where m.company_id = p_company
      and m.user_id = (select auth.uid())
      and m.role = any (p_roles)
  );
$$;

-- For definer functions that act on behalf of an API caller: true when the
-- caller works in the company, or when there is no API caller at all (a
-- migration, the service role, a definer chain started by the database). It
-- is how a definer function avoids telling a caller about a row RLS would
-- have hidden from them.
create function public.can_see_company(p_company uuid)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select coalesce(auth.jwt() ->> 'role', '') not in ('anon', 'authenticated')
      or p_company in (select public.member_company_ids());
$$;

-- The client records that are this account, one per company that quotes it.
create function public.my_client_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select c.id
  from public.clients c
  where c.user_id = (select auth.uid());
$$;

revoke all on function public.member_company_ids() from public, anon, authenticated;
grant execute on function public.member_company_ids() to authenticated;
revoke all on function public.has_company_role(uuid, public.company_role[]) from public, anon, authenticated;
grant execute on function public.has_company_role(uuid, public.company_role[]) to authenticated;
revoke all on function public.can_see_company(uuid) from public, anon, authenticated;
grant execute on function public.can_see_company(uuid) to anon, authenticated;
revoke all on function public.my_client_ids() from public, anon, authenticated;
grant execute on function public.my_client_ids() to authenticated;

-- ---------------------------------------------------------------------------
-- Memberships for anyone promoted since 0020
-- ---------------------------------------------------------------------------

-- 0020 made every admin of the time a member of the first company. Anyone
-- promoted through profiles.role between that migration and this one would
-- otherwise lose the panel here. Same statement, same no-op on conflict.
insert into public.company_members (company_id, user_id, role)
select c.id, p.id, 'admin'::public.company_role
from public.profiles p
cross join (select id from public.companies order by created_at, id limit 1) c
where p.role = 'admin'
on conflict (company_id, user_id) do nothing;

-- ---------------------------------------------------------------------------
-- No more implicit company
-- ---------------------------------------------------------------------------

alter table public.clients     alter column company_id drop default;
alter table public.projects    alter column company_id drop default;
alter table public.quotes      alter column company_id drop default;
alter table public.price_books alter column company_id drop default;
alter table public.leads       alter column company_id drop default;

-- ---------------------------------------------------------------------------
-- Business tables: everything, within the caller's companies
-- ---------------------------------------------------------------------------

-- One policy per table, replacing its *_admin_all. USING decides which rows
-- a statement can reach; WITH CHECK that a row written lands in one of the
-- caller's companies. Children carry their own company_id (0020), so no
-- policy joins to its parent.
drop policy clients_admin_all on public.clients;
drop policy projects_admin_all on public.projects;
drop policy quotes_admin_all on public.quotes;
drop policy quote_items_admin_all on public.quote_items;
drop policy quote_groups_admin_all on public.quote_groups;
drop policy price_books_admin_all on public.price_books;
drop policy price_book_groups_admin_all on public.price_book_groups;
drop policy price_book_items_admin_all on public.price_book_items;
drop policy leads_admin_all on public.leads;
drop policy reference_counters_admin_all on public.reference_counters;

do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'clients', 'projects', 'quotes', 'quote_items', 'quote_groups',
    'price_books', 'price_book_groups', 'price_book_items', 'leads',
    'reference_counters'
  ] loop
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (company_id in (select public.member_company_ids()))
         with check (company_id in (select public.member_company_ids()))',
      v_table || '_member_all', v_table
    );
  end loop;
end
$$;

-- Leads: no anonymous insert until each company has a form of its own; a
-- lead without a company belongs to nobody.
drop policy leads_insert_public on public.leads;
revoke insert on public.leads from anon;

-- ---------------------------------------------------------------------------
-- Settings: every member reads, admins and owners change
-- ---------------------------------------------------------------------------

drop policy company_settings_admin_all on public.company_settings;

grant select, update on public.company_settings to authenticated;

create policy company_settings_select_member on public.company_settings
  for select to authenticated
  using (company_id in (select public.member_company_ids()));

create policy company_settings_update_manager on public.company_settings
  for update to authenticated
  using (public.has_company_role(company_id, array['owner', 'admin']::public.company_role[]))
  with check (public.has_company_role(company_id, array['owner', 'admin']::public.company_role[]));

-- ---------------------------------------------------------------------------
-- Companies and members: visible to their own people
-- ---------------------------------------------------------------------------

drop policy companies_select_member on public.companies;
create policy companies_select_member on public.companies
  for select to authenticated
  using (id in (select public.member_company_ids()));

-- Co-workers see each other (the team, who wrote a quote); nobody sees the
-- members of a company they are not in. Writes stay with the service role
-- and the definer functions that check the caller.
drop policy company_members_select_own on public.company_members;
create policy company_members_select_member on public.company_members
  for select to authenticated
  using (company_id in (select public.member_company_ids()));

-- ---------------------------------------------------------------------------
-- Profiles: a person and their co-workers
-- ---------------------------------------------------------------------------

-- profiles_admin_all let any admin rewrite any profile, which across
-- companies would be anyone's. Replaced by: change your own name and phone,
-- read your own profile and those of the people you work with.
drop policy profiles_admin_all on public.profiles;

revoke insert, update, delete on public.profiles from authenticated;
grant update (full_name, phone) on public.profiles to authenticated;

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create function public.works_with(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.company_members them
    where them.user_id = p_user
      and them.company_id in (select public.member_company_ids())
  );
$$;

revoke all on function public.works_with(uuid) from public, anon, authenticated;
grant execute on function public.works_with(uuid) to authenticated;

create policy profiles_select_coworker on public.profiles
  for select to authenticated
  using (public.works_with(id));

-- ---------------------------------------------------------------------------
-- References: allocated only for a company the caller works in
-- ---------------------------------------------------------------------------

create or replace function public.next_reference(p_company uuid, p_prefix text)
returns text
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_year  integer := extract(year from now())::integer;
  v_value integer;
begin
  -- Staff of that company, or a definer function already running on someone's
  -- behalf (accepting a quote by its token opens a project). Without the
  -- company in the check, one company could burn another's numbers.
  if not (p_company in (select public.member_company_ids())
          or current_user not in ('anon', 'authenticated')) then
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

-- ---------------------------------------------------------------------------
-- The status guards stop describing other companies' quotes
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.guard_quote_item_edit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_status     quote_status;
  v_old_status quote_status;
begin
  if tg_op = 'DELETE' then
    select status into v_status from public.quotes where id = old.quote_id;

    -- A null parent on DELETE is the on-delete-cascade path, not an RLS
    -- artifact (this function is security definer) and not a bug: deleting
    -- a quote cascades to its items via `on delete cascade`, and the RI
    -- cascade fires this BEFORE DELETE trigger after the parent row is
    -- already gone from public.quotes in the same command, so the lookup
    -- above finds nothing. Deleting a whole quote is deliberately legal
    -- even once sent: it destroys the record rather than silently altering
    -- the figure under a client who is looking at it, which is what this
    -- guard exists to stop. It does not retire the access token, only frees
    -- it - quotes.access_token carries a unique constraint and nothing
    -- more, so a later quote could reuse the same token and a link already
    -- in a client's hands would then resolve to different numbers. That is
    -- a concern for whoever builds quote deletion in the admin UI, not for
    -- this trigger.
    if v_status is null or v_status = 'draft' then
      return old;
    end if;

    raise exception
      'Quote % is % and cannot be edited. Return it to draft first.', old.quote_id, v_status
      using errcode = 'P0001';
  end if;

  -- INSERT or UPDATE from here down. A null parent can no longer be read as
  -- "not visible to me" now that this function runs security definer - it
  -- means the referenced quote genuinely does not exist, and must raise
  -- rather than fall through to the draft-quote fast path below.
  --
  -- Side effect worth knowing: an orphan insert used to surface as the
  -- foreign key's own 23503 (PostgREST renders that as HTTP 409). This
  -- BEFORE trigger runs ahead of the FK check, so it now surfaces as P0001
  -- (HTTP 400). Nothing consumes the distinction today, but admin-UI code
  -- that special-cases foreign-key violations will not see one here.
  --
  -- The new parent is looked up only among the companies the caller works in
  -- (0021), unless the row stays on the quote it was already on -- a row the
  -- caller reached through RLS, or through a token function updating a quote
  -- it was given. Otherwise "Quote X is sent" would tell anyone with a UUID
  -- what state another company's quote is in; now it does not exist.
  select status into v_status
  from public.quotes
  where id = new.quote_id
    and ((tg_op = 'UPDATE' and new.quote_id = old.quote_id) or public.can_see_company(company_id));
  if v_status is null then
    raise exception 'Quote % does not exist.', new.quote_id using errcode = 'P0001';
  end if;

  if tg_op = 'UPDATE' and new.quote_id is distinct from old.quote_id then
    -- Reparenting a line moves it out of one quote and into another. On
    -- UPDATE, new.quote_id is never null, so checking only the new parent
    -- (as the very first version of this function did) never consults the
    -- old parent at all - a line can be pulled out of a sent quote into a
    -- draft one, passing the draft fast path below, and the sent quote's
    -- total silently drops. Both ends of the move must be draft.
    select status into v_old_status from public.quotes where id = old.quote_id;
    if v_old_status is null then
      raise exception 'Quote % does not exist.', old.quote_id using errcode = 'P0001';
    end if;

    if v_status = 'draft' and v_old_status = 'draft' then
      return new;
    end if;

    raise exception
      'Quote % is % and quote % is %; a line can only move between two draft quotes.',
      old.quote_id, v_old_status, new.quote_id, v_status
      using errcode = 'P0001';
  end if;

  if v_status = 'draft' then
    return new;
  end if;

  -- The one permitted change on a non-draft quote (restated verbatim from
  -- 0009_quote_immutability.sql): the client ticking a recommended extra,
  -- and only while the quote is sent - not accepted or rejected, and not on
  -- a base (non-recommended) line. Comparing the rows as jsonb minus
  -- client_selected is exact: it refuses a price change smuggled into the
  -- same statement as the toggle, because removing only client_selected
  -- still leaves the changed price behind and the two sides no longer
  -- match.
  if tg_op = 'UPDATE'
     and v_status = 'sent'
     and old.is_recommended
     and (to_jsonb(new) - 'client_selected') = (to_jsonb(old) - 'client_selected')
  then
    return new;
  end if;

  -- The second permitted change, added by this migration, at any
  -- non-draft status: a catalogue item being deleted unlinks this line's
  -- price_book_item_id via `on delete set null` and touches nothing else.
  -- Without this carve-out that cascading UPDATE hits this guard and
  -- raises, and the DELETE on price_book_items fails outright. See this
  -- file's header for why the transition is safe and why it is not
  -- restricted to 'sent' the way client_selected is.
  if tg_op = 'UPDATE'
     and old.price_book_item_id is not null
     and new.price_book_item_id is null
     and (to_jsonb(new) - 'price_book_item_id') = (to_jsonb(old) - 'price_book_item_id')
  then
    return new;
  end if;

  raise exception
    'Quote % is % and cannot be edited. Return it to draft first.', new.quote_id, v_status
    using errcode = 'P0001';
end;
$function$;

CREATE OR REPLACE FUNCTION public.guard_quote_group_edit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_status quote_status;
  v_quote  uuid := case when tg_op = 'DELETE' then old.quote_id else new.quote_id end;
begin
  -- As in guard_quote_item_edit: a new parent is looked up only among the
  -- caller's companies, so the error never reports another company's quote.
  select status into v_status
  from public.quotes
  where id = v_quote
    and (tg_op = 'DELETE'
         or (tg_op = 'UPDATE' and new.quote_id = old.quote_id)
         or public.can_see_company(company_id));

  if v_status is null and tg_op = 'DELETE' then
    return old;
  end if;
  -- A settings row never changes quote: that would carry it off a frozen one.
  if tg_op = 'UPDATE' and new.quote_id is distinct from old.quote_id then
    raise exception 'A quote group cannot move to another quote.' using errcode = 'P0001';
  end if;
  if v_status is null then
    raise exception 'Quote % does not exist.', v_quote using errcode = 'P0001';
  end if;
  if v_status <> 'draft' then
    raise exception
      'Quote % is % and cannot be edited. Return it to draft first.', v_quote, v_status
      using errcode = 'P0001';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$function$;

-- ---------------------------------------------------------------------------
-- Clients: every company that quotes them
-- ---------------------------------------------------------------------------

-- An account is one person; each company that quotes them keeps its own
-- client record. The views read all of them, and say which company each
-- quote and project comes from: references are only unique per company, so
-- a reference alone no longer names a document.
create or replace view public.client_quotes as
  select q.id,
         q.reference,
         q.client_id,
         q.project_id,
         q.title,
         q.status,
         q.start_date_planned,
         q.valid_until,
         q.client_notes,
         q.access_token,
         q.sent_at,
         q.responded_at,
         q.created_by,
         q.created_at,
         q.updated_at,
         q.company_id,
         s.trade_name as company_name
  from public.quotes q
  left join public.company_settings s on s.company_id = q.company_id
  where q.client_id in (select public.my_client_ids())
    and q.status <> 'draft';

create or replace view public.client_projects as
  select p.id,
         p.client_id,
         p.reference,
         p.name,
         p.status,
         p.start_date_planned,
         p.end_date_actual,
         p.address,
         p.created_at,
         p.company_id,
         s.trade_name as company_name
  from public.projects p
  left join public.company_settings s on s.company_id = p.company_id
  where p.client_id in (select public.my_client_ids());

create or replace view public.client_quote_items as
 SELECT i.id,
    i.quote_id,
    i.group_name,
    i.name,
    i.description,
    i.unit,
    i.quantity,
        CASE
            WHEN hidden.yes THEN NULL::numeric
            ELSE i.unit_price
        END AS unit_price,
        CASE
            WHEN hidden.yes THEN NULL::numeric
            ELSE i.discount_pct
        END AS discount_pct,
    i.is_recommended,
    i.client_selected,
    i."position",
        CASE
            WHEN hidden.yes THEN NULL::numeric
            ELSE quote_item_total(i.quantity, i.unit_price, i.discount_pct)
        END AS line_total
   FROM quote_items i
     LEFT JOIN quote_groups g ON g.quote_id = i.quote_id AND g.name = i.group_name
     CROSS JOIN LATERAL ( SELECT NOT i.is_recommended AND COALESCE(g.display, 'detailed'::quote_group_display) <> 'detailed'::quote_group_display AS yes) hidden
  WHERE NOT (NOT i.is_recommended AND COALESCE(g.display, 'detailed'::quote_group_display) = 'total_only'::quote_group_display) AND (i.quote_id IN ( SELECT q.id
           FROM quotes q
          WHERE (q.client_id IN ( SELECT public.my_client_ids() AS my_client_ids)) AND q.status <> 'draft'::quote_status));

create or replace view public.client_quote_totals as
 SELECT t.quote_id,
    t.base_total,
    t.recommended_total,
    t.selected_extras_total,
    t.grand_total,
    q.vat_rate,
    vat_amount(t.grand_total, q.vat_rate)::numeric(12,2) AS vat_total,
    (t.grand_total + vat_amount(t.grand_total, q.vat_rate))::numeric(12,2) AS total_with_vat
   FROM quotes q
     JOIN LATERAL ( SELECT q.id AS quote_id,
            COALESCE(sum(quote_item_total(i.quantity, i.unit_price, i.discount_pct)) FILTER (WHERE NOT i.is_recommended), 0::numeric)::numeric(12,2) AS base_total,
            COALESCE(sum(quote_item_total(i.quantity, i.unit_price, i.discount_pct)) FILTER (WHERE i.is_recommended), 0::numeric)::numeric(12,2) AS recommended_total,
            COALESCE(sum(quote_item_total(i.quantity, i.unit_price, i.discount_pct)) FILTER (WHERE i.is_recommended AND i.client_selected), 0::numeric)::numeric(12,2) AS selected_extras_total,
            (COALESCE(sum(quote_item_total(i.quantity, i.unit_price, i.discount_pct)) FILTER (WHERE NOT i.is_recommended), 0::numeric) + COALESCE(sum(quote_item_total(i.quantity, i.unit_price, i.discount_pct)) FILTER (WHERE i.is_recommended AND i.client_selected), 0::numeric))::numeric(12,2) AS grand_total
           FROM quote_items i
          WHERE i.quote_id = q.id) t ON true
  WHERE (q.client_id IN ( SELECT public.my_client_ids() AS my_client_ids)) AND q.status <> 'draft'::quote_status;

-- current_client_id() returned one record and so could only ever show one
-- company's quotes. Nothing reads it now; it stays until the contract step so
-- an old deployment calling it does not break mid-rollout.

-- ---------------------------------------------------------------------------
-- Confirming an account links, never creates
-- ---------------------------------------------------------------------------

-- A record a company made for this address becomes this account's, in every
-- company that made one. The trigger fires on every update of auth.users,
-- sign-ins included, so a record a company creates later is linked the next
-- time the person signs in -- never at the moment staff type the address,
-- which would tell them the address already has an account somewhere.
--
-- Nothing is created: in a product many companies use, a person who confirms
-- an account on their own is nobody's client yet.
create or replace function public.handle_confirmed_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_name text;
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

  -- clients.email is citext, so the comparison is case-insensitive.
  update public.clients
     set user_id = new.id
   where email = new.email::citext
     and user_id is null;

  return new;
end;
$$;

-- The trigger listened to email_confirmed_at alone. Listening to
-- last_sign_in_at as well is what makes "the next time they sign in" true.
drop trigger on_auth_user_confirmed on auth.users;
create trigger on_auth_user_confirmed
  after insert or update of email_confirmed_at, last_sign_in_at on auth.users
  for each row execute function public.handle_confirmed_user();

-- 0017 deleted the client record of anyone promoted to staff, because
-- confirmation used to create one for everybody. Confirmation creates none
-- now, and working in one company is no reason to stop being another
-- company's client, so the rule and its trigger go.
drop trigger profiles_promoted_to_staff on public.profiles;
drop function public.profile_promoted_to_staff();
drop function public.forget_staff_client(uuid);

notify pgrst, 'reload schema';
