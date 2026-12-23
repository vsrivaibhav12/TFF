-- Faster access rules for Tally, Billing and Payroll. Nobody sees more or less than before.
--
-- The rules called a function for every row, and each call looked the person up again: 889 ledgers meant 889 look-ups.
-- Now the person's reach is worked out once per query ("(select f())" is evaluated once) and the rows are matched to it.
-- The rules for writing are unchanged, apart from the super admin check being evaluated once.
--
-- Safe to run more than once.

begin;

-- What can_view_collections() answers, for the whole query: 'all', 'some' (see the next function) or 'none'.
create or replace function public.collections_read_scope()
returns text
language sql
stable security definer
set search_path to 'public'
as $$
  select case
    when public.current_user_role() = 'admin' then 'all'
    when public.current_user_role() = 'team'
         and (public.user_has_capability('collections.view') or public.user_has_capability('collections.manage'))
      then case when exists (select 1 from public.collections_access a where a.user_id = auth.uid() and a.scope = 'all') then 'all' else 'some' end
    else 'none'
  end
$$;

-- The clients granted one by one or through their group.
create or replace function public.collections_granted_clients()
returns setof uuid
language sql
stable security definer
set search_path to 'public'
as $$
  select a.client_id from public.collections_access a
  where a.user_id = auth.uid() and a.scope = 'client' and a.client_id is not null
  union
  select c.id from public.collections_access a join public.clients c on c.group_id = a.group_id
  where a.user_id = auth.uid() and a.scope = 'group' and a.group_id is not null
$$;

revoke all on function public.collections_read_scope() from public, anon;
revoke all on function public.collections_granted_clients() from public, anon;
grant execute on function public.collections_read_scope() to authenticated, service_role;
grant execute on function public.collections_granted_clients() to authenticated, service_role;

do $$
declare
  sees constant text := '((select public.collections_read_scope()) = ''all'' or ((select public.collections_read_scope()) = ''some'' and %s in (select public.collections_granted_clients())))';
  p record;
begin
  -- Reading.
  execute format('alter policy tally_ledgers_collections_read on public.tally_ledgers using (client_id is not null and %s)', format(sees, 'client_id'));
  execute format('alter policy bill_tracking_read on public.bill_tracking using %s', format(sees, 'client_id'));
  execute format('alter policy bill_claims_read on public.bill_claims using %s', format(sees, 'client_id'));
  execute format('alter policy bill_events_read on public.bill_events using %s', format(sees, 'client_id'));
  execute format('alter policy collection_cases_read on public.collection_cases using %s', format(sees, 'client_id'));
  -- These follow a parent row, whose own rule already applies the reach above.
  execute format('alter policy tally_bills_collections_read on public.tally_bills using ((select public.collections_read_scope()) <> ''none'' and ledger_guid in (select l.guid from public.tally_ledgers l where l.client_id is not null and %s))', format(sees, 'l.client_id'));
  execute format('alter policy tally_receipts_read on public.tally_receipts using ((select public.collections_read_scope()) <> ''none'' and ledger_guid in (select l.guid from public.tally_ledgers l where l.client_id is not null and %s))', format(sees, 'l.client_id'));
  execute format('alter policy collection_attempts_read on public.collection_attempts using (case_id in (select c.id from public.collection_cases c where %s))', format(sees, 'c.client_id'));

  -- Super admin only: the same check, once per query.
  for p in
    select tablename, policyname, cmd from pg_policies
    where schemaname = 'public' and permissive = 'PERMISSIVE' and coalesce(qual, with_check) is not null
      and coalesce(qual, 'current_user_is_prime_admin()') = 'current_user_is_prime_admin()'
      and coalesce(with_check, 'current_user_is_prime_admin()') = 'current_user_is_prime_admin()'
  loop
    if p.cmd <> 'INSERT' then
      execute format('alter policy %I on public.%I using ((select public.current_user_is_prime_admin()))', p.policyname, p.tablename);
    end if;
    if p.cmd in ('ALL', 'INSERT', 'UPDATE') then
      execute format('alter policy %I on public.%I with check ((select public.current_user_is_prime_admin()))', p.policyname, p.tablename);
    end if;
  end loop;
end $$;

commit;
