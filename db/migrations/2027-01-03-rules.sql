-- Rules: when something happens, tell someone, assign it, or fill in a column.
--
-- 1. rules: what each rule says. rule_seen: the last value a rule saw, so that it can tell a change.
-- 2. rule_hits: each time a rule acted, at most once for the same happening. rule_runs: each run.
-- 3. people_who_see(): asks the database, as each person, whether they may see a record. A rule tells nobody about a
--    record they may not open.
--
-- Rules run once a day in a scheduled job of their own, or when an admin presses Run now (as that admin, never with the
-- service key), never during a save or a Tally sync. Nothing of Tally is changed.
-- Only adds. Safe to run again.
begin;

create table if not exists public.rules (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(btrim(name)) between 1 and 80),
  source        text not null check (source in ('bills', 'tasks', 'clients') or source ~ '^register:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'),
  definition    jsonb not null check (pg_column_size(definition) < 20000),
  is_on         boolean not null default false,
  on_since      timestamptz,
  -- Whether rule_seen holds the values as they were when the rule was turned on.
  has_baseline  boolean not null default false,
  running_since timestamptz,
  last_run_at   timestamptz,
  last_problem  text check (char_length(last_problem) <= 500),
  is_archived   boolean not null default false,
  owner_id      uuid references public.users_profile(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create table if not exists public.rule_seen (
  rule_id    uuid not null references public.rules(id) on delete cascade,
  record_key text not null,
  value      text not null default '',
  primary key (rule_id, record_key)
);
create table if not exists public.rule_hits (
  id           uuid primary key default gen_random_uuid(),
  rule_id      uuid not null references public.rules(id) on delete cascade,
  record_key   text not null,
  record_label text not null,
  mark         text not null check (char_length(mark) <= 500),
  outcome      text not null default 'started' check (outcome in ('started', 'done', 'skipped', 'failed')),
  details      text not null default '',
  acted_at     timestamptz not null default now()
);
create unique index if not exists uq_rule_hits_once on public.rule_hits (rule_id, md5(record_key || '|' || mark));
create index if not exists idx_rule_hits_rule on public.rule_hits (rule_id, acted_at desc);
create table if not exists public.rule_runs (
  id       uuid primary key default gen_random_uuid(),
  rule_id  uuid not null references public.rules(id) on delete cascade,
  ran_at   timestamptz not null default now(),
  looked   integer not null default 0,
  done     integer not null default 0,
  skipped  integer not null default 0,
  failed   integer not null default 0,
  note     text not null default ''
);
create index if not exists idx_rule_runs_rule on public.rule_runs (rule_id, ran_at desc);

alter table public.rules enable row level security;
alter table public.rule_seen enable row level security;
alter table public.rule_hits enable row level security;
alter table public.rule_runs enable row level security;
revoke all on table public.rules, public.rule_seen, public.rule_hits, public.rule_runs from anon, public, authenticated;
grant select, insert, update on table public.rules to authenticated;
grant select, insert, update on table public.rule_hits to authenticated;
grant select, insert on table public.rule_runs to authenticated;
grant select, insert, update, delete on table public.rule_seen to authenticated;
grant all on table public.rules, public.rule_seen, public.rule_hits, public.rule_runs to service_role;

drop policy if exists rules_admin on public.rules;
create policy rules_admin on public.rules for all to authenticated using ((select public.current_user_role()) = 'admin') with check ((select public.current_user_role()) = 'admin');
drop policy if exists rule_hits_admin on public.rule_hits;
create policy rule_hits_admin on public.rule_hits for all to authenticated using ((select public.current_user_role()) = 'admin') with check ((select public.current_user_role()) = 'admin');
drop policy if exists rule_runs_admin on public.rule_runs;
create policy rule_runs_admin on public.rule_runs for all to authenticated using ((select public.current_user_role()) = 'admin') with check ((select public.current_user_role()) = 'admin');
drop policy if exists rule_seen_admin on public.rule_seen;
create policy rule_seen_admin on public.rule_seen for all to authenticated using ((select public.current_user_role()) = 'admin') with check ((select public.current_user_role()) = 'admin');

-- Runs each question as the person themselves, so the ordinary access rules answer it and are not written twice.
-- 'bill_change' asks whether the person may work on the bill, not only see it. Only the scheduled job and admins may call this.
create or replace function public.people_who_see(p_kind text, p_id text, p_users uuid[])
returns setof uuid
language plpgsql security invoker
set search_path = public
as $$
declare
  u uuid;
  yes boolean;
  v_role text := current_user;
  v_claims text := coalesce(current_setting('request.jwt.claims', true), '');
begin
  if current_user = 'authenticated' and public.current_user_role() is distinct from 'admin' then raise exception 'Only an admin can ask this' using errcode = '42501'; end if;
  if p_kind not in ('tasks', 'clients', 'register', 'bills', 'bill_change') then raise exception 'Unknown kind' using errcode = '22023'; end if;
  foreach u in array p_users loop
    if not exists (select 1 from public.users_profile where id = u and is_active and not is_deleted and role in ('admin', 'team')) then continue; end if;
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    set local role authenticated;
    yes := case p_kind
      when 'tasks' then exists (select 1 from public.tasks where id = p_id::uuid)
      when 'clients' then exists (select 1 from public.clients where id = p_id::uuid)
      when 'register' then exists (select 1 from public.register_rows where id = p_id::uuid)
      when 'bills' then exists (select 1 from public.tally_bills where id = p_id::uuid)
      else exists (select 1 from public.tally_bills b join public.tally_ledgers l on l.guid = b.ledger_guid where b.id = p_id::uuid and public.can_manage_collections(l.client_id)) end;
    execute format('set local role %I', v_role);
    perform set_config('request.jwt.claims', v_claims, true);
    if yes then return next u; end if;
  end loop;
end
$$;
revoke all on function public.people_who_see(text, text, uuid[]) from public, anon, authenticated;
grant execute on function public.people_who_see(text, text, uuid[]) to authenticated, service_role;

commit;
