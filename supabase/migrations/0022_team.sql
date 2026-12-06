-- A company's team: invitations, roles, removal, and new companies.
--
-- Companies are not signed up for; the operator creates each one and invites
-- its owner (create_company). From there a company grows only by invitation:
-- an admin or the owner invites an address with a role, the invitation is
-- emailed as a link carrying a token, and the person who signs in with THAT
-- address redeems it. Nobody is added to a company without proving they hold
-- the mailbox, and an inviter never learns whether an address already has an
-- account -- the answer to an invitation is the same either way.
--
-- Tokens are 256 random bits, handed out once and stored only as a SHA-256
-- hash: a leaked table does not leak a working link.
--
-- The token never reaches the person who invites. Holding it is what lets an
-- account be made for the invited address (/invite/[token]), so it must only
-- ever travel to that mailbox: an admin who could read it could make the
-- account of somebody they invited, choose its password, and see whatever
-- other companies have shared with that address. invite_to_company answers
-- with the invitation's id; only the server that emails the link
-- (invitation_token, service role) or the operator creating a company
-- (create_company) ever holds a token.
--
-- Every write goes through a security definer function that checks the
-- caller's role in the company first; the tables themselves take no writes
-- from signed-in users.

-- ---------------------------------------------------------------------------
-- Invitations
-- ---------------------------------------------------------------------------

create table public.company_invitations (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies (id) on delete cascade,
  email       citext not null check (length(email) between 3 and 254),
  role        public.company_role not null,
  token_hash  text not null unique,
  invited_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null
);

-- One open invitation per address and company: inviting again replaces it.
create unique index company_invitations_pending_key
  on public.company_invitations (company_id, email)
  where accepted_at is null;

comment on table public.company_invitations is
  'Who has been invited to which company, with what role. The link token is stored only as its SHA-256 hash.';

alter table public.company_invitations enable row level security;

-- Admins and owners see their company's invitations -- every column but the
-- hash, which nothing outside these functions needs.
revoke all on public.company_invitations from public, anon, authenticated;
grant select (id, company_id, email, role, invited_by, created_at, expires_at, accepted_at)
  on public.company_invitations to authenticated;
grant all on public.company_invitations to service_role;

create policy company_invitations_select_manager on public.company_invitations
  for select to authenticated
  using (public.has_company_role(company_id, array['owner', 'admin']::public.company_role[]));

-- Every link emailed, by company, for the daily allowance below. Rows older
-- than a day are pruned as new ones arrive.
create table public.invitation_sends (
  id         bigint generated always as identity primary key,
  company_id uuid not null references public.companies (id) on delete cascade,
  sent_at    timestamptz not null default now()
);

create index invitation_sends_company_idx on public.invitation_sends (company_id, sent_at);

alter table public.invitation_sends enable row level security;
revoke all on public.invitation_sends from public, anon, authenticated;
grant all on public.invitation_sends to service_role;

comment on table public.invitation_sends is
  'One row per invitation link emailed, kept a day: what the daily allowance counts.';

-- How many invitation emails a company may send in a day. Invitations come
-- from the product's own sending domain with the company's name in them, so
-- without a ceiling an admin could use them to mail strangers in bulk.
create function public.max_invitation_sends_per_day()
returns integer
language sql
immutable
as $$ select 100 $$;

-- The hash of a token, as stored.
create function public.invitation_token_hash(p_token text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select encode(extensions.digest(p_token, 'sha256'), 'hex');
$$;

revoke all on function public.invitation_token_hash(text) from public, anon, authenticated;

-- How many open invitations a company may have at once: enough for any real
-- team, few enough that the product cannot be used to mail strangers in bulk.
create function public.max_pending_invitations()
returns integer
language sql
immutable
as $$ select 200 $$;

-- Writes a pending invitation and returns its id and token. Internal: the
-- entry points below check who is asking first, and decide who gets the token.
create function public.issue_invitation(
  p_company uuid,
  p_email   text,
  p_role    public.company_role,
  p_by      uuid
)
returns table (invitation_id uuid, token text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email citext := lower(btrim(coalesce(p_email, '')))::citext;
  v_token text   := encode(extensions.gen_random_bytes(32), 'hex');
  v_id    uuid;
begin
  -- Deliberately loose: one @, something on each side, a dot in the domain.
  -- The mailbox proves the rest when the link is used.
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    raise exception 'Escribe un correo válido.' using errcode = '22023';
  end if;

  -- An owner invitation is the operator's: only another owner invitation
  -- replaces it.
  if p_role <> 'owner' and exists (
    select 1 from public.company_invitations
    where company_id = p_company and email = v_email and accepted_at is null and role = 'owner'
  ) then
    raise exception 'Esa dirección tiene pendiente una invitación de propietario.' using errcode = '42501';
  end if;

  delete from public.company_invitations
  where company_id = p_company and email = v_email and accepted_at is null;

  if (select count(*) from public.company_invitations
      where company_id = p_company and accepted_at is null and expires_at > now())
     >= public.max_pending_invitations() then
    raise exception 'Hay demasiadas invitaciones pendientes. Retira alguna antes de invitar a más gente.'
      using errcode = '54000';
  end if;

  insert into public.company_invitations (company_id, email, role, token_hash, invited_by)
  values (p_company, v_email, p_role, public.invitation_token_hash(v_token), p_by)
  returning id into v_id;

  invitation_id := v_id;
  token := v_token;
  return next;
end;
$$;

revoke all on function public.issue_invitation(uuid, text, public.company_role, uuid) from public, anon, authenticated;
revoke all on function public.max_pending_invitations() from public, anon, authenticated;
revoke all on function public.max_invitation_sends_per_day() from public, anon, authenticated;

-- An admin or the owner invites someone as admin or staff, and gets back the
-- invitation's id -- not its token (see the top of this file). Ownership is
-- not handed out by invitation: a company has the one owner the operator
-- named.
create function public.invite_to_company(p_company uuid, p_email text, p_role public.company_role)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_company_role(p_company, array['owner', 'admin']::public.company_role[]) then
    raise exception 'Solo los administradores invitan al equipo.' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'staff') then
    raise exception 'Se invita como administrador o como equipo.' using errcode = '22023';
  end if;

  -- Accepting would change nothing for someone already here; say so instead
  -- of sending a link that does nothing. The admin can see the team's
  -- addresses anyway, so this tells them nothing new.
  if exists (
    select 1
    from public.company_members m
    join auth.users u on u.id = m.user_id
    where m.company_id = p_company
      and u.email::citext = lower(btrim(coalesce(p_email, '')))::citext
  ) then
    raise exception 'Esa persona ya está en el equipo. Cambia sus permisos desde la lista.' using errcode = '23505';
  end if;

  return (select i.invitation_id
          from public.issue_invitation(p_company, p_email, p_role, (select auth.uid())) i);
end;
$$;

revoke all on function public.invite_to_company(uuid, text, public.company_role) from public, anon, authenticated;
grant execute on function public.invite_to_company(uuid, text, public.company_role) to authenticated;

-- A fresh token for an open invitation; any earlier link stops working. For
-- the server that emails the link, right after invite_to_company, and for
-- nobody else.
create function public.invitation_token(p_invitation uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_token   text := encode(extensions.gen_random_bytes(32), 'hex');
  v_company uuid;
begin
  select company_id into v_company
  from public.company_invitations
  where id = p_invitation
    and accepted_at is null
    and expires_at > now()
  for update;

  if v_company is null then
    raise exception 'No hay ninguna invitación pendiente con ese id.' using errcode = 'P0002';
  end if;

  delete from public.invitation_sends where sent_at < now() - interval '1 day';
  if (select count(*) from public.invitation_sends
      where company_id = v_company and sent_at > now() - interval '1 day')
     >= public.max_invitation_sends_per_day() then
    raise exception 'Esta empresa ya ha enviado hoy todas las invitaciones que puede. Prueba mañana.'
      using errcode = '54000';
  end if;

  update public.company_invitations
     set token_hash = public.invitation_token_hash(v_token)
   where id = p_invitation;

  insert into public.invitation_sends (company_id) values (v_company);

  return v_token;
end;
$$;

revoke all on function public.invitation_token(uuid) from public, anon, authenticated;
grant execute on function public.invitation_token(uuid) to service_role;

-- What the invitation page shows to whoever holds the link: the company, the
-- role and the address it is for. Null for anything that is not an open,
-- unexpired invitation, so a guessed token learns nothing.
create function public.invitation_preview(p_token text)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'company_name', s.trade_name,
    'role',         i.role,
    'email',        i.email
  )
  from public.company_invitations i
  join public.company_settings s on s.company_id = i.company_id
  where i.token_hash = public.invitation_token_hash(coalesce(p_token, ''))
    and i.accepted_at is null
    and i.expires_at > now();
$$;

revoke all on function public.invitation_preview(text) from public, anon, authenticated;
-- The service role reads it too: it checks the invitation before making the
-- invited account (src/lib/invitations/service.ts).
grant execute on function public.invitation_preview(text) to anon, authenticated, service_role;

-- Redeems an invitation for the signed-in caller, whose own address must be
-- the one invited. Returns the company joined. Someone already in the
-- company keeps the role they have.
create function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user       uuid := (select auth.uid());
  v_email      citext;
  v_invitation public.company_invitations;
begin
  if v_user is null then
    raise exception 'Entra con tu cuenta para aceptar la invitación.' using errcode = '42501';
  end if;

  select * into v_invitation
  from public.company_invitations
  where token_hash = public.invitation_token_hash(coalesce(p_token, ''))
    and accepted_at is null
    and expires_at > now()
  for update;

  if not found then
    raise exception 'La invitación no es válida o ha caducado.' using errcode = 'P0002';
  end if;

  -- Only a confirmed address counts: an address nobody has proved they hold
  -- must not be able to take up an invitation sent to it.
  select u.email::citext into v_email
  from auth.users u
  where u.id = v_user and u.email_confirmed_at is not null;
  if v_email is distinct from v_invitation.email then
    raise exception 'Esta invitación es para otra dirección de correo.' using errcode = '42501';
  end if;

  insert into public.company_members (company_id, user_id, role)
  values (v_invitation.company_id, v_user, v_invitation.role)
  on conflict (company_id, user_id) do nothing;

  update public.company_invitations
     set accepted_at = now(), accepted_by = v_user
   where id = v_invitation.id;

  return v_invitation.company_id;
end;
$$;

revoke all on function public.accept_invitation(text) from public, anon, authenticated;
grant execute on function public.accept_invitation(text) to authenticated;

-- Withdraws a pending invitation; its link stops working.
create function public.revoke_invitation(p_invitation uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company uuid;
begin
  -- An owner invitation is the operator's to withdraw, not an admin's.
  select company_id into v_company
  from public.company_invitations
  where id = p_invitation and accepted_at is null and role <> 'owner';

  if v_company is null
     or not public.has_company_role(v_company, array['owner', 'admin']::public.company_role[]) then
    raise exception 'No hay ninguna invitación pendiente con ese id.' using errcode = '42501';
  end if;

  delete from public.company_invitations where id = p_invitation;
end;
$$;

revoke all on function public.revoke_invitation(uuid) from public, anon, authenticated;
grant execute on function public.revoke_invitation(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- The team
-- ---------------------------------------------------------------------------

-- The people of one company, for anyone who works in it: name, address and
-- role. Definer because the address lives in auth.users.
create function public.company_team(p_company uuid)
returns table (user_id uuid, full_name text, email text, role public.company_role, joined_at timestamptz)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if p_company not in (select public.member_company_ids()) then
    raise exception 'No trabajas en esta empresa.' using errcode = '42501';
  end if;

  return query
    select m.user_id, p.full_name, u.email::text, m.role, m.created_at
    from public.company_members m
    join auth.users u on u.id = m.user_id
    left join public.profiles p on p.id = m.user_id
    where m.company_id = p_company
    order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end,
             coalesce(p.full_name, u.email::text);
end;
$$;

revoke all on function public.company_team(uuid) from public, anon, authenticated;
grant execute on function public.company_team(uuid) to authenticated;

-- An admin or the owner moves someone between admin and staff. Not the
-- owner, not themselves (so nobody locks themselves out mid-click), and
-- never to owner.
create function public.set_member_role(p_company uuid, p_user uuid, p_role public.company_role)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_current public.company_role;
begin
  if not public.has_company_role(p_company, array['owner', 'admin']::public.company_role[]) then
    raise exception 'Solo los administradores cambian los permisos.' using errcode = '42501';
  end if;
  if p_role not in ('admin', 'staff') then
    raise exception 'Los permisos son administrador o equipo.' using errcode = '22023';
  end if;
  if p_user = (select auth.uid()) then
    raise exception 'No puedes cambiar tus propios permisos.' using errcode = '42501';
  end if;

  select role into v_current from public.company_members where company_id = p_company and user_id = p_user;
  if v_current is null or v_current = 'owner' then
    raise exception 'No se pueden cambiar los permisos de esta persona.' using errcode = '42501';
  end if;

  update public.company_members set role = p_role where company_id = p_company and user_id = p_user;
end;
$$;

revoke all on function public.set_member_role(uuid, uuid, public.company_role) from public, anon, authenticated;
grant execute on function public.set_member_role(uuid, uuid, public.company_role) to authenticated;

-- An admin or the owner takes someone out of the company. Their work stays:
-- quotes keep created_by, which is set null only if the account itself goes.
create function public.remove_member(p_company uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_current public.company_role;
begin
  if not public.has_company_role(p_company, array['owner', 'admin']::public.company_role[]) then
    raise exception 'Solo los administradores quitan a alguien del equipo.' using errcode = '42501';
  end if;
  if p_user = (select auth.uid()) then
    raise exception 'No puedes quitarte a ti mismo del equipo.' using errcode = '42501';
  end if;

  select role into v_current from public.company_members where company_id = p_company and user_id = p_user;
  if v_current is null or v_current = 'owner' then
    raise exception 'No se puede quitar a esta persona del equipo.' using errcode = '42501';
  end if;

  delete from public.company_members where company_id = p_company and user_id = p_user;
end;
$$;

revoke all on function public.remove_member(uuid, uuid) from public, anon, authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- New companies: the operator's
-- ---------------------------------------------------------------------------

-- Creates a company with its settings, an empty first price book and an
-- invitation for its owner, and returns the company and the invitation
-- token. Executable by the service role only (scripts/create-company.mjs):
-- companies are not signed up for.
create function public.create_company(p_trade_name text, p_owner_email text)
returns table (company_id uuid, token text)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_company uuid;
  v_name    text := btrim(coalesce(p_trade_name, ''));
begin
  if length(v_name) not between 1 and 120 then
    raise exception 'El nombre de la empresa tiene que tener entre 1 y 120 caracteres.' using errcode = '22023';
  end if;

  insert into public.companies default values returning id into v_company;

  insert into public.company_settings (company_id, trade_name, default_vat_rate)
  values (v_company, v_name, 21);

  insert into public.price_books (company_id, name, position)
  values (v_company, 'Tarifario general', 1);

  company_id := v_company;
  token := (select i.token from public.issue_invitation(v_company, p_owner_email, 'owner', null) i);
  return next;
end;
$$;

revoke all on function public.create_company(text, text) from public, anon, authenticated;
grant execute on function public.create_company(text, text) to service_role;

notify pgrst, 'reload schema';
