-- Billing and collections, part 1: who can reach which receivables.
--
--   collections_access   grants per person: all receivables, a client group, or a single client
--
-- Capabilities still decide what a person can do (collections.view, collections.manage); grants decide which
-- clients. Admins reach everything. Assignment to a client no longer gives receivables access.
--
-- Also: the firm-wide reads (history, invoices, ledger links, all cases) move from the collections.reports
-- capability to the super admin only, and that capability's grants are removed.
--
-- Depends on 2026-11-29-collections-*.sql. Safe to run more than once. Apply before deploying the code.

begin;

create table if not exists public.collections_access (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.users_profile(id) on delete cascade,
  scope       text not null check (scope in ('all', 'group', 'client')),
  group_id    uuid references public.client_groups(id) on delete cascade,
  client_id   uuid references public.clients(id) on delete cascade,
  granted_by  uuid not null references public.users_profile(id),
  granted_at  timestamptz not null default now(),
  check (
    (scope = 'all' and group_id is null and client_id is null)
    or (scope = 'group' and group_id is not null and client_id is null)
    or (scope = 'client' and client_id is not null and group_id is null)
  )
);
create unique index if not exists idx_collections_access_unique
  on public.collections_access (user_id, scope, coalesce(group_id::text, ''), coalesce(client_id::text, ''));
create index if not exists idx_collections_access_user on public.collections_access (user_id);
create index if not exists idx_collections_access_group on public.collections_access (group_id) where group_id is not null;
create index if not exists idx_collections_access_client on public.collections_access (client_id) where client_id is not null;

alter table public.collections_access enable row level security;
revoke all on table public.collections_access from anon, public;
grant select, insert, delete on table public.collections_access to authenticated;
grant all on table public.collections_access to service_role;

-- Read: your own grants, and admins read everyone's. Write: super admin only.
drop policy if exists collections_access_read on public.collections_access;
create policy collections_access_read on public.collections_access for select to authenticated
  using (user_id = (select auth.uid()) or public.current_user_role() = 'admin');

drop policy if exists collections_access_insert on public.collections_access;
create policy collections_access_insert on public.collections_access for insert to authenticated
  with check (public.current_user_is_prime_admin() and granted_by = (select auth.uid()));

drop policy if exists collections_access_delete on public.collections_access;
create policy collections_access_delete on public.collections_access for delete to authenticated
  using (public.current_user_is_prime_admin());

-- The capability check for any user (the existing user_has_capability only knows the signed-in one).
create or replace function public.user_has_capability_for(p_user uuid, cap text)
returns boolean
language plpgsql
stable
security definer
set search_path to 'public'
as $$
declare
  v_template uuid;
begin
  if p_user is null then
    return false;
  end if;
  if exists (select 1 from staff_capabilities where user_id = p_user and capability = cap and revoked_at is null) then
    return true;
  end if;
  if exists (select 1 from staff_capabilities where user_id = p_user and capability = cap and revoked_at is not null) then
    return false;
  end if;
  select active_role_template_id into v_template from users_profile where id = p_user;
  if v_template is not null then
    return exists (select 1 from staff_role_template_capabilities where template_id = v_template and capability = cap);
  end if;
  return false;
end
$$;

revoke all on function public.user_has_capability_for(uuid, text) from public;
grant execute on function public.user_has_capability_for(uuid, text) to authenticated, service_role;

-- Does a grant cover this client for this person?
create or replace function public.collections_covers(p_user uuid, p_client uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select exists (
    select 1 from public.collections_access a
    where a.user_id = p_user
      and (
        a.scope = 'all'
        or (a.scope = 'client' and a.client_id = p_client)
        or (a.scope = 'group' and a.group_id is not null and a.group_id = (select c.group_id from public.clients c where c.id = p_client))
      )
  )
$$;

revoke all on function public.collections_covers(uuid, uuid) from public;
grant execute on function public.collections_covers(uuid, uuid) to authenticated, service_role;

-- Rewritten: reach now comes from grants, not from assignment or clients.read.all.
create or replace function public.can_view_collections(p_client_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select case
    when public.current_user_role() = 'admin' then true
    when public.current_user_role() = 'team'
         and (public.user_has_capability('collections.view') or public.user_has_capability('collections.manage'))
      then public.collections_covers(auth.uid(), p_client_id)
    else false
  end
$$;

create or replace function public.can_manage_collections(p_client_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select case
    when public.current_user_role() = 'admin' then true
    when public.current_user_role() = 'team' and public.user_has_capability('collections.manage')
      then public.collections_covers(auth.uid(), p_client_id)
    else false
  end
$$;

-- Who can a bill or client be assigned to? Admins, and staff who can manage collections for this client.
-- Returns nothing unless the caller can manage the client.
create or replace function public.collections_eligible_assignees(p_client_id uuid)
returns table (user_id uuid, full_name text)
language sql
stable
security definer
set search_path to 'public'
as $$
  select u.id, u.full_name
  from public.users_profile u
  where public.can_manage_collections(p_client_id)
    and u.is_active
    and not coalesce(u.is_deleted, false)
    and (
      u.role = 'admin'
      or (u.role = 'team'
          and public.user_has_capability_for(u.id, 'collections.manage')
          and public.collections_covers(u.id, p_client_id))
    )
  order by u.full_name
$$;

revoke all on function public.collections_eligible_assignees(uuid) from public;
grant execute on function public.collections_eligible_assignees(uuid) to authenticated, service_role;

-- Firm-wide reads: super admin only (analytics, unbilled work, cash flow).
drop policy if exists collections_history_read on public.collections_history;
create policy collections_history_read on public.collections_history for select to authenticated
  using (public.current_user_is_prime_admin());

drop policy if exists collection_cases_reports_read on public.collection_cases;
drop policy if exists collection_attempts_reports_read on public.collection_attempts;

drop policy if exists tally_invoices_reports_read on public.tally_invoices;
create policy tally_invoices_reports_read on public.tally_invoices for select to authenticated
  using (public.current_user_is_prime_admin());

create or replace view public.tally_ledger_links with (security_invoker = false) as
  select guid, client_id, closing_balance, balance_as_of
  from public.tally_ledgers
  where client_id is not null and is_present and not ignored
    and public.current_user_is_prime_admin();

revoke all on public.tally_ledger_links from anon, public;
grant select on public.tally_ledger_links to authenticated, service_role;

-- The collections.reports capability is gone.
delete from public.staff_role_template_capabilities where capability = 'collections.reports';
delete from public.staff_capabilities where capability = 'collections.reports';

commit;
