-- What the review of 0020 and 0021 found: one way to lock a person out of
-- signing in, and a few things that were slower or looser than they need be.

-- ---------------------------------------------------------------------------
-- Linking must never fail a sign-in
-- ---------------------------------------------------------------------------

-- handle_confirmed_user runs inside every sign-in (0021). A company links a
-- person to one client record at most (clients_company_user_key), so when the
-- account's address matches a second, unlinked record of a company that
-- already has them, that record is left alone. Before this, the update broke
-- the unique key, the trigger raised, and the sign-in failed -- every time,
-- until somebody deleted the record.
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
  update public.clients c
     set user_id = new.id
   where c.email = new.email::citext
     and c.user_id is null
     and not exists (
       select 1 from public.clients mine
       where mine.company_id = c.company_id
         and mine.user_id = new.id
     );

  return new;
end;
$$;

-- The lookup above runs on every sign-in. 0020 replaced the global unique
-- key on email with a per-company one, which a search by address alone
-- cannot use.
create index clients_email_unlinked_idx on public.clients (email) where user_id is null;

-- ---------------------------------------------------------------------------
-- Smaller things
-- ---------------------------------------------------------------------------

-- Only the status guards use it, and they run as their owner. Granting it to
-- callers served no purpose, and an anonymous call only errored.
revoke execute on function public.can_see_company(uuid) from anon, authenticated;

-- Deleting a price-book item, a project or a client looks these up.
create index quote_items_price_book_item_idx on public.quote_items (price_book_item_id)
  where price_book_item_id is not null;
create index quotes_project_idx on public.quotes (project_id) where project_id is not null;
create index leads_client_idx on public.leads (client_id) where client_id is not null;

-- Evaluate the caller once per statement, not once per row.
alter policy profiles_select_own on public.profiles using (id = (select auth.uid()));

notify pgrst, 'reload schema';
