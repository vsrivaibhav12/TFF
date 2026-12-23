-- Service trackers: a sheet-like view of one service, set up by an admin.
--
-- 1. tracker_columns: the shared library of columns (turnover, a date, a choice...), used by any service.
-- 2. service_trackers: one row for each service, holding its stages and columns and how they behave (jsonb, in order).
-- 3. tracker_task_values / tracker_client_values: what people fill in, for one job or for the client (by financial year or for good).
-- 4. tracker_not_needed: clients who do not need this service from the firm, with the reason.
-- 5. Stages are ordinary checklist steps (task_steps.tracker_stage_id), so the task page and the tracker always agree.
--    New tasks of a service with a tracker get its stages however they are created.
-- 6. The database itself refuses a sign-off by the wrong person, by the same person twice, or before the earlier stage.
--
-- Additive: nothing changes for a service until its tracker is published. Safe to run more than once.

begin;

create table if not exists public.tracker_columns (
  id uuid primary key default extensions.uuid_generate_v4(),
  name text not null check (length(btrim(name)) between 1 and 60),
  kind text not null check (kind in ('text', 'amount', 'date', 'choice', 'yesno', 'person', 'reference', 'file')),
  -- job: this task only. client: a standing fact. client_year: a fact for one financial year, such as turnover.
  scope text not null default 'job' check (scope in ('job', 'client', 'client_year')),
  options text[] not null default '{}',
  -- A column that shows something the task already holds, so the ARN typed here is the one on the task page.
  task_field text unique check (task_field in ('arn_reference', 'bill_reference', 'bill_amount')),
  is_archived boolean not null default false,
  created_by uuid references public.users_profile(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (scope = 'job' or kind <> 'file'),
  check (task_field is null or scope = 'job')
);
create unique index if not exists uq_tracker_columns_name on public.tracker_columns (lower(btrim(name))) where not is_archived;

insert into public.tracker_columns (name, kind, scope, task_field) values
  ('ARN', 'reference', 'job', 'arn_reference'), ('Bill number', 'text', 'job', 'bill_reference'), ('Bill amount', 'amount', 'job', 'bill_amount')
on conflict do nothing;
insert into public.tracker_columns (name, kind, scope) values ('Turnover', 'amount', 'client_year') on conflict do nothing;

create table if not exists public.service_trackers (
  sub_service_id uuid primary key references public.sub_services(id) on delete cascade,
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  updated_by uuid references public.users_profile(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.tracker_task_values (
  task_id uuid not null references public.tasks(id) on delete cascade,
  column_id uuid not null references public.tracker_columns(id) on delete cascade,
  value text not null,
  updated_by uuid references public.users_profile(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (task_id, column_id)
);
create table if not exists public.tracker_client_values (
  client_id uuid not null references public.clients(id) on delete cascade,
  column_id uuid not null references public.tracker_columns(id) on delete cascade,
  -- FY2025-26 for a yearly fact, empty for a standing one.
  fy text not null default '' check (fy = '' or fy ~ '^FY[0-9]{4}-[0-9]{2}$'),
  value text not null,
  updated_by uuid references public.users_profile(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (client_id, column_id, fy)
);
create index if not exists idx_tracker_client_values_column on public.tracker_client_values (column_id);

create table if not exists public.tracker_not_needed (
  sub_service_id uuid not null references public.sub_services(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  reason text not null check (length(btrim(reason)) between 1 and 200),
  created_by uuid references public.users_profile(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (sub_service_id, client_id)
);

alter table public.tasks add column if not exists target_date date;
alter table public.tasks add column if not exists tracker_note text;
alter table public.task_steps add column if not exists tracker_stage_id uuid;
create unique index if not exists uq_task_steps_tracker_stage on public.task_steps (task_id, tracker_stage_id) where tracker_stage_id is not null;

-- Who may read and write -------------------------------------------------------------------------
alter table public.tracker_columns enable row level security;
alter table public.service_trackers enable row level security;
alter table public.tracker_task_values enable row level security;
alter table public.tracker_client_values enable row level security;
alter table public.tracker_not_needed enable row level security;
revoke all on public.tracker_columns, public.service_trackers, public.tracker_task_values, public.tracker_client_values, public.tracker_not_needed from anon;

drop policy if exists tracker_columns_read on public.tracker_columns;
create policy tracker_columns_read on public.tracker_columns for select to authenticated using ((select current_user_role()) in ('admin', 'team'));
drop policy if exists tracker_columns_admin on public.tracker_columns;
create policy tracker_columns_admin on public.tracker_columns for all to authenticated
  using ((select current_user_role()) = 'admin') with check ((select current_user_role()) = 'admin');

drop policy if exists service_trackers_read on public.service_trackers;
create policy service_trackers_read on public.service_trackers for select to authenticated using ((select current_user_role()) in ('admin', 'team'));
drop policy if exists service_trackers_admin on public.service_trackers;
create policy service_trackers_admin on public.service_trackers for all to authenticated
  using ((select current_user_role()) = 'admin') with check ((select current_user_role()) = 'admin');

-- Values follow the task: whoever can see it can read them, and needs a task permission to change them.
drop policy if exists tracker_task_values_read on public.tracker_task_values;
create policy tracker_task_values_read on public.tracker_task_values for select to authenticated
  using ((select current_user_role()) = 'admin' or task_id in (select id from public.tasks));
drop policy if exists tracker_task_values_write on public.tracker_task_values;
create policy tracker_task_values_write on public.tracker_task_values for all to authenticated
  using ((select current_user_role()) = 'admin'
    or (((select user_has_capability('tasks.edit')) or (select user_has_capability('tasks.complete'))) and task_id in (select id from public.tasks)))
  with check ((select current_user_role()) = 'admin'
    or (((select user_has_capability('tasks.edit')) or (select user_has_capability('tasks.complete'))) and task_id in (select id from public.tasks)));

-- A fact about a client is open to whoever can see the client or a task of theirs.
drop policy if exists tracker_client_values_read on public.tracker_client_values;
create policy tracker_client_values_read on public.tracker_client_values for select to authenticated
  using ((select current_user_role()) = 'admin' or client_id in (select id from public.clients) or client_id in (select client_id from public.tasks));
drop policy if exists tracker_client_values_write on public.tracker_client_values;
create policy tracker_client_values_write on public.tracker_client_values for all to authenticated
  using ((select current_user_role()) = 'admin'
    or (((select user_has_capability('tasks.edit')) or (select user_has_capability('tasks.complete'))) and client_id in (select client_id from public.tasks)))
  with check ((select current_user_role()) = 'admin'
    or (((select user_has_capability('tasks.edit')) or (select user_has_capability('tasks.complete'))) and client_id in (select client_id from public.tasks)));

drop policy if exists tracker_not_needed_read on public.tracker_not_needed;
create policy tracker_not_needed_read on public.tracker_not_needed for select to authenticated using ((select current_user_role()) in ('admin', 'team'));
drop policy if exists tracker_not_needed_admin on public.tracker_not_needed;
create policy tracker_not_needed_admin on public.tracker_not_needed for all to authenticated
  using ((select current_user_role()) = 'admin') with check ((select current_user_role()) = 'admin');

-- Files in a file column: private, kept under the task's id, open to whoever can see the task.
insert into storage.buckets (id, name, public, file_size_limit) values ('tracker-files', 'tracker-files', false, 4194304) on conflict (id) do nothing;
drop policy if exists tracker_files_read on storage.objects;
create policy tracker_files_read on storage.objects for select to authenticated
  using (bucket_id = 'tracker-files' and (storage.foldername(name))[1] in (select id::text from public.tasks));
drop policy if exists tracker_files_add on storage.objects;
create policy tracker_files_add on storage.objects for insert to authenticated
  with check (bucket_id = 'tracker-files' and (storage.foldername(name))[1] in (select id::text from public.tasks)
    and ((select current_user_role()) = 'admin' or (select user_has_capability('tasks.edit')) or (select user_has_capability('tasks.complete'))));

-- Stages on tasks ---------------------------------------------------------------------------------

-- An open task carries the stages of its service's tracker, whichever screen or job made it so: a new task, one that
-- is reopened, sent back or restored, and one moved to another service. Finished tasks are left as they were.
-- A stage that applies only to some clients is not "required", so it can never hold up a task it does not concern;
-- the portal checks those itself before a task is completed.
create or replace function public.seed_tracker_stages()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_items jsonb;
  g record;
begin
  if new.is_deleted or new.status in ('completed', 'cancelled') then return new; end if;
  select items into v_items from public.service_trackers where sub_service_id = new.sub_service_id;

  if tg_op = 'UPDATE' then
    -- Stages this service does not have, or has hidden: unsigned ones go, signed ones stay as history.
    delete from public.task_steps s where s.task_id = new.id and s.tracker_stage_id is not null and s.completed_at is null
      and not exists (select 1 from jsonb_array_elements(coalesce(v_items, '[]'::jsonb)) i
                      where i->>'type' = 'stage' and i->>'id' = s.tracker_stage_id::text and coalesce((i->>'hidden')::boolean, false) = false);
    update public.task_steps s set is_required = false where s.task_id = new.id and s.tracker_stage_id is not null and s.is_required
      and not exists (select 1 from jsonb_array_elements(coalesce(v_items, '[]'::jsonb)) i
                      where i->>'type' = 'stage' and i->>'id' = s.tracker_stage_id::text and coalesce((i->>'hidden')::boolean, false) = false);
  end if;
  if v_items is null then return new; end if;

  for g in
    select (i.item->>'id')::uuid as id, i.item->>'name' as name, nullif(i.item->>'templateStepId', '')::uuid as template_step_id,
           ((i.item->'onlyIf') is null or jsonb_typeof(i.item->'onlyIf') = 'null') as required
    from jsonb_array_elements(v_items) with ordinality as i(item, ord)
    where i.item->>'type' = 'stage' and coalesce((i.item->>'hidden')::boolean, false) = false order by i.ord
  loop
    update public.task_steps s set title = g.name, is_required = g.required
    where s.task_id = new.id and s.tracker_stage_id = g.id and (s.title is distinct from g.name or s.is_required is distinct from g.required);
    insert into public.task_steps (task_id, step_order, title, is_required, tracker_stage_id, source_template_step_id)
    select new.id, coalesce((select max(x.step_order) from public.task_steps x where x.task_id = new.id), 0) + 1, g.name, g.required, g.id, g.template_step_id
    where not exists (select 1 from public.task_steps x where x.task_id = new.id and x.tracker_stage_id = g.id);
  end loop;
  return new;
end;
$$;
revoke all on function public.seed_tracker_stages() from public, anon, authenticated;
drop trigger if exists seed_tracker_stages on public.tasks;
create trigger seed_tracker_stages after insert or update of status, sub_service_id, is_deleted on public.tasks
  for each row execute function public.seed_tracker_stages();

-- Save a tracker and bring the tasks into line, all or nothing. Row level security applies, so only an admin can.
--   * steps that came from the same checklist step become the stage, with their sign-offs
--   * open tasks get the stages they lack; unsigned steps of hidden stages go; signed ones always stay
--   * finished tasks are never given anything new
create or replace function public.publish_tracker(p_sub_service_id uuid, p_items jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  g record;
  v_rows integer;
  v_added integer := 0;
  v_open integer;
begin
  if (select current_user_role()) is distinct from 'admin' then
    raise exception 'Only an admin can change a tracker' using errcode = '42501';
  end if;
  insert into public.service_trackers (sub_service_id, items, updated_by, updated_at)
  values (p_sub_service_id, p_items, auth.uid(), now())
  on conflict (sub_service_id) do update set items = excluded.items, updated_by = excluded.updated_by, updated_at = excluded.updated_at;

  select count(*) into v_open from public.tasks where sub_service_id = p_sub_service_id and is_deleted = false and status not in ('completed', 'cancelled');

  for g in
    select (i.item->>'id')::uuid as id, i.item->>'name' as name, nullif(i.item->>'templateStepId', '')::uuid as template_step_id,
           coalesce((i.item->>'hidden')::boolean, false) as hidden,
           ((i.item->'onlyIf') is null or jsonb_typeof(i.item->'onlyIf') = 'null') as required
    from jsonb_array_elements(p_items) with ordinality as i(item, ord)
    where i.item->>'type' = 'stage' order by i.ord
  loop
    if g.template_step_id is not null then
      update public.task_steps s set tracker_stage_id = g.id
      from public.tasks t
      where s.source_template_step_id = g.template_step_id and s.tracker_stage_id is null and t.id = s.task_id and t.sub_service_id = p_sub_service_id
        and s.id = (select x.id from public.task_steps x where x.task_id = s.task_id and x.source_template_step_id = g.template_step_id order by x.completed_at nulls last, x.id limit 1)
        and not exists (select 1 from public.task_steps x where x.task_id = s.task_id and x.tracker_stage_id = g.id);
    end if;

    if g.hidden then
      delete from public.task_steps s using public.tasks t
      where t.id = s.task_id and t.sub_service_id = p_sub_service_id and t.is_deleted = false and t.status not in ('completed', 'cancelled')
        and s.tracker_stage_id = g.id and s.completed_at is null;
      -- A signed one stays as history, and never holds the task up.
      update public.task_steps s set is_required = false from public.tasks t
      where t.id = s.task_id and t.sub_service_id = p_sub_service_id and t.status not in ('completed', 'cancelled') and s.tracker_stage_id = g.id and s.is_required;
      continue;
    end if;

    update public.task_steps s set title = g.name, is_required = g.required
    from public.tasks t
    where t.id = s.task_id and t.sub_service_id = p_sub_service_id and t.is_deleted = false and t.status not in ('completed', 'cancelled')
      and s.tracker_stage_id = g.id and (s.title is distinct from g.name or s.is_required is distinct from g.required);

    -- A step number is unique within a task, so a new stage goes after whatever is there.
    insert into public.task_steps (task_id, step_order, title, is_required, tracker_stage_id, source_template_step_id)
    select t.id, coalesce((select max(x.step_order) from public.task_steps x where x.task_id = t.id), 0) + 1, g.name, g.required, g.id, g.template_step_id
    from public.tasks t
    where t.sub_service_id = p_sub_service_id and t.is_deleted = false and t.status not in ('completed', 'cancelled')
      and not exists (select 1 from public.task_steps x where x.task_id = t.id and x.tracker_stage_id = g.id);
    get diagnostics v_rows = row_count;
    v_added := v_added + v_rows;
  end loop;
  return jsonb_build_object('open_tasks', v_open, 'stages_added', v_added);
end;
$$;
revoke all on function public.publish_tracker(uuid, jsonb) from public, anon;
grant execute on function public.publish_tracker(uuid, jsonb) to authenticated;

-- The rules nobody can go round -------------------------------------------------------------------
create or replace function public.guard_tracker_stage()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_items jsonb;
  v_stage jsonb;
begin
  -- The server's own jobs and migrations have no signed-in person.
  if v_uid is null then return new; end if;
  if tg_op = 'UPDATE' and old.tracker_stage_id is not null and new.tracker_stage_id is distinct from old.tracker_stage_id then
    raise exception 'A stage cannot be moved to another column' using errcode = '42501';
  end if;
  if new.tracker_stage_id is null or new.completed_at is null then return new; end if;
  if tg_op = 'UPDATE' and old.completed_at is not null and new.completed_by is not distinct from old.completed_by then return new; end if;

  -- Sign-offs made before the stage joined a tracker are history, not new ones.
  if tg_op = 'UPDATE' and old.tracker_stage_id is null and old.completed_at is not null then return new; end if;
  if new.completed_by is distinct from v_uid then
    raise exception 'You can only sign off as yourself' using errcode = '42501';
  end if;

  select st.items into v_items from public.tasks t join public.service_trackers st on st.sub_service_id = t.sub_service_id where t.id = new.task_id;
  select i into v_stage from jsonb_array_elements(coalesce(v_items, '[]'::jsonb)) i where i->>'id' = new.tracker_stage_id::text;
  if v_stage is null then return new; end if;

  if jsonb_typeof(v_stage->'people') = 'array' and jsonb_array_length(v_stage->'people') > 0
     and (select current_user_role()) <> 'admin' and not (v_stage->'people') ? v_uid::text then
    raise exception 'You are not one of the people for this stage' using errcode = '42501';
  end if;
  if nullif(v_stage->>'notSameAs', '') is not null and exists (
    select 1 from public.task_steps s where s.task_id = new.task_id and s.tracker_stage_id::text = v_stage->>'notSameAs' and s.completed_by = v_uid
  ) then
    raise exception 'Someone else needs to do this stage' using errcode = '42501';
  end if;
  -- An earlier stage that applies only to some clients is judged by the portal, which knows the client''s figures.
  if nullif(v_stage->>'after', '') is not null
     and exists (select 1 from jsonb_array_elements(v_items) i where i->>'id' = v_stage->>'after' and coalesce((i->>'hidden')::boolean, false) = false
                   and ((i->'onlyIf') is null or jsonb_typeof(i->'onlyIf') = 'null'))
     and not exists (select 1 from public.task_steps s where s.task_id = new.task_id and s.tracker_stage_id::text = v_stage->>'after' and s.completed_at is not null) then
    raise exception 'An earlier stage is not signed off yet' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_tracker_stage() from public, anon, authenticated;
drop trigger if exists guard_tracker_stage on public.task_steps;
create trigger guard_tracker_stage before insert or update on public.task_steps for each row execute function public.guard_tracker_stage();

commit;
