-- Clients who share a PAN, and clients with several GST registrations.
--
-- 1. Two clients may have one PAN when they are separate businesses of the same person. Someone has to say so
--    (clients.shares_pan); without that the database still refuses a second client on a PAN, whatever screen it comes from.
--    Two clients with the same PAN and the same name are always refused.
-- 2. client_gst_registrations: a client's further GSTINs, for example in other states. clients.gstin stays the main one.
-- 3. tasks.gst_registration_id: which registration a task is for. Empty means the main one, so no existing task changes.
-- 4. sub_services.per_gst_registration: the service is filed for each registration, so each gets its own task.
--    Switched on here for the GSTR returns; it makes no difference to a client with one GSTIN.
-- 5. "Not needed" on a tracker can be said of one registration.
-- 6. The deadline functions list and create one task for each registration. They still accept rows without one.
--
-- No task, client or access rule changes. Safe to run more than once. Apply BEFORE deploying the code that uses it:
--   npm run db:apply-migration db/migrations/2026-12-29-shared-pan-and-gst-registrations.sql

begin;

-- 1. One PAN, several businesses ------------------------------------------------------------------
alter table public.clients add column if not exists shares_pan boolean not null default false;
alter table public.clients add column if not exists main_gst_closed boolean not null default false;
create unique index if not exists uq_clients_pan_unshared on public.clients (pan) where is_deleted = false and shares_pan = false;
create unique index if not exists uq_clients_pan_name on public.clients (pan, lower(btrim(regexp_replace(business_name, '\s+', ' ', 'g')))) where is_deleted = false and pan is not null;
drop index if exists public.idx_clients_pan_active;

-- 2. Further GST registrations --------------------------------------------------------------------
create table if not exists public.client_gst_registrations (
  id uuid primary key default extensions.uuid_generate_v4(),
  client_id uuid not null references public.clients(id) on delete cascade,
  gstin text not null check (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
  -- What the firm calls it, needed only when two are in one state.
  label text check (label is null or length(btrim(label)) between 1 and 60),
  is_active boolean not null default true,
  created_by uuid references public.users_profile(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, client_id)
);
create unique index if not exists uq_gst_registrations_gstin on public.client_gst_registrations (gstin) where is_active;
create index if not exists idx_gst_registrations_client on public.client_gst_registrations (client_id);

alter table public.client_gst_registrations enable row level security;
revoke all on public.client_gst_registrations from anon;
-- Whoever can see the client, or a task of theirs, can see which registration it is for.
drop policy if exists gst_registrations_read on public.client_gst_registrations;
create policy gst_registrations_read on public.client_gst_registrations for select to authenticated
  using ((select current_user_role()) = 'admin' or client_id in (select id from public.clients) or client_id in (select client_id from public.tasks));
drop policy if exists gst_registrations_write on public.client_gst_registrations;
create policy gst_registrations_write on public.client_gst_registrations for all to authenticated
  using ((select current_user_role()) = 'admin' or ((select current_user_role()) = 'team' and (select user_has_capability('clients.edit'))))
  with check ((select current_user_role()) = 'admin' or ((select current_user_role()) = 'team' and (select user_has_capability('clients.edit'))));

-- A further GSTIN carries the client's PAN (characters 3 to 12) and is nobody's main one.
create or replace function public.guard_gst_registration()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare c record;
begin
  if not new.is_active then return new; end if;
  select pan, gstin into c from public.clients where id = new.client_id;
  if c.gstin is null then raise exception 'Add the client''s main GSTIN first' using errcode = '23514'; end if;
  if substr(new.gstin, 3, 10) <> substr(c.gstin, 3, 10) or (c.pan is not null and substr(new.gstin, 3, 10) <> c.pan) then
    raise exception 'This GSTIN belongs to another PAN' using errcode = '23514';
  end if;
  if exists (select 1 from public.clients x where x.gstin = new.gstin and x.is_deleted = false) then
    raise exception 'This GSTIN is already the main one of a client' using errcode = '23505';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_gst_registration() from public, anon, authenticated;
drop trigger if exists guard_gst_registration on public.client_gst_registrations;
create trigger guard_gst_registration before insert or update on public.client_gst_registrations for each row execute function public.guard_gst_registration();

-- The other way round: a client's own PAN and GSTIN cannot be changed so that they no longer fit.
create or replace function public.guard_client_gstin()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.is_deleted then return new; end if;
  if tg_op = 'UPDATE' and new.gstin is not distinct from old.gstin and new.pan is not distinct from old.pan then return new; end if;
  if new.gstin is not null and exists (select 1 from public.client_gst_registrations r join public.clients x on x.id = r.client_id and x.is_deleted = false where r.gstin = new.gstin and r.is_active) then
    raise exception 'This GSTIN is already listed as a further GST registration of a client' using errcode = '23505';
  end if;
  if tg_op = 'UPDATE' and exists (select 1 from public.client_gst_registrations r where r.client_id = new.id and r.is_active
       and (new.gstin is null or substr(r.gstin, 3, 10) <> substr(new.gstin, 3, 10) or (new.pan is not null and substr(r.gstin, 3, 10) <> new.pan))) then
    raise exception 'This client has further GST registrations that would not fit. Close them first' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_client_gstin() from public, anon, authenticated;
drop trigger if exists guard_client_gstin on public.clients;
create trigger guard_client_gstin before insert or update of gstin, pan on public.clients for each row execute function public.guard_client_gstin();

-- 3 and 4. Tasks and services ---------------------------------------------------------------------
alter table public.sub_services add column if not exists per_gst_registration boolean not null default false;
update public.sub_services set per_gst_registration = true where name ~* '^GSTR' and is_deleted = false;

alter table public.tasks add column if not exists gst_registration_id uuid;
alter table public.tasks drop constraint if exists tasks_gst_registration_fkey;
-- Both columns together, so a task can never carry another client's registration.
alter table public.tasks add constraint tasks_gst_registration_fkey foreign key (gst_registration_id, client_id) references public.client_gst_registrations (id, client_id);
create index if not exists idx_tasks_gst_registration on public.tasks (gst_registration_id) where gst_registration_id is not null;

drop index if exists public.uniq_active_task_per_period;
create unique index uniq_active_task_per_period on public.tasks (client_id, sub_service_id, period_month, period_year, coalesce(gst_registration_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where is_deleted = false and period_month is not null and period_year is not null;
drop index if exists public.uniq_active_task_period_key;
create unique index uniq_active_task_period_key on public.tasks (client_id, sub_service_id, period_key, coalesce(gst_registration_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where is_deleted = false and period_key is not null;

-- 5. Not needed, for one registration -------------------------------------------------------------
alter table public.tracker_not_needed add column if not exists gst_registration_id uuid;
alter table public.tracker_not_needed drop constraint if exists tracker_not_needed_pkey;
alter table public.tracker_not_needed drop constraint if exists tracker_not_needed_registration_fkey;
alter table public.tracker_not_needed add constraint tracker_not_needed_registration_fkey foreign key (gst_registration_id, client_id) references public.client_gst_registrations (id, client_id) on delete cascade;
create unique index if not exists uq_tracker_not_needed on public.tracker_not_needed (sub_service_id, client_id, gst_registration_id) nulls not distinct;

-- 6. Deadlines --------------------------------------------------------------------------------------
-- Whether a task may be made for this registration of this client. Empty is the main one.
create or replace function public.gst_registration_open(p_client_id uuid, p_registration_id uuid, p_per_registration boolean)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_registration_id is not null then p_per_registration and exists (select 1 from public.client_gst_registrations r where r.id = p_registration_id and r.client_id = p_client_id and r.is_active)
    when not p_per_registration then true
    else not exists (select 1 from public.clients c where c.id = p_client_id and c.main_gst_closed and exists (select 1 from public.client_gst_registrations r where r.client_id = c.id and r.is_active))
  end;
$$;
revoke all on function public.gst_registration_open(uuid, uuid, boolean) from public, anon, authenticated;

-- The four functions below are the live ones with the registration added. Their arguments are unchanged.

create or replace function public.list_deadline_clients(p_sub_service_id uuid, p_period_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare
  v_role text := (select current_user_role());
  v_per boolean := coalesce((select s.per_gst_registration from public.sub_services s where s.id = p_sub_service_id), false);
begin
  if auth.uid() is null
     or not (v_role = 'admin' or (v_role = 'team' and user_has_capability('compliance.generate_tasks'))) then
    raise exception 'You do not have permission to create tasks from deadlines' using errcode = '42501';
  end if;

  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.business_name)
    from (
      select
        c.id as client_id,
        c.business_name,
        reg.id as registration_id,
        reg.gstin as registration_gstin,
        reg.label as registration_label,
        v_per as per_registration,
        g.name as group_name,
        css.default_assignee_id,
        p.gst_filing_frequency,
        to_jsonb(p) as profile,
        (
          select t.id from public.tasks t
          where t.client_id = c.id
            and t.sub_service_id = p_sub_service_id
            and t.period_key = p_period_key
            and t.is_deleted = false
            and (not v_per or t.gst_registration_id is not distinct from reg.id)
          limit 1
        ) as existing_task_id
      from public.client_sub_services css
      join public.clients c on c.id = css.client_id and c.is_deleted = false
      -- One row for each open GST registration where the service is filed for each, otherwise one for the client.
      -- The GSTIN is given only when there is more than one to tell apart.
      cross join lateral (
        select null::uuid as id, case when v_per and m.more then c.gstin end as gstin, null::text as label
        from (select exists (select 1 from public.client_gst_registrations r where r.client_id = c.id and r.is_active) as more) m
        where not (v_per and m.more and c.main_gst_closed)
        union all
        select r.id, r.gstin, r.label from public.client_gst_registrations r where v_per and r.client_id = c.id and r.is_active
      ) reg
      left join public.client_groups g on g.id = c.group_id
      left join public.client_compliance_profiles p on p.client_id = c.id
      where css.sub_service_id = p_sub_service_id
        and css.is_active is not false
    ) x
  ), '[]'::jsonb);
end;
$$;

create or replace function public.create_deadline_tasks(p_sub_service_id uuid, p_period_key text, p_period_type text, p_period_year integer, p_period_month integer, p_period_quarter integer, p_due_date date, p_priority text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare
  v_uid uuid := auth.uid();
  v_role text := (select current_user_role());
  v_prefix text;
  v_max integer;
  v_billable boolean;
  r jsonb;
  v_client uuid;
  v_reg uuid;
  v_per boolean;
  v_assignee uuid;
  v_title text;
  v_id uuid;
  v_num text;
  v_created jsonb := '[]'::jsonb;
  v_failed jsonb := '[]'::jsonb;
begin
  if v_uid is null
     or not (v_role = 'admin' or (v_role = 'team' and user_has_capability('compliance.generate_tasks'))) then
    raise exception 'You do not have permission to create tasks from deadlines' using errcode = '42501';
  end if;
  if p_priority is null or p_priority not in ('low', 'medium', 'high', 'urgent') then
    raise exception 'Invalid priority' using errcode = '22023';
  end if;
  if p_period_key is null or p_due_date is null or p_sub_service_id is null then
    raise exception 'A sub-service, period and due date are required' using errcode = '22023';
  end if;
  -- tasks_due_date_check: a task cannot be due before the day it is created.
  if p_due_date < current_date then
    raise exception 'The due date cannot be in the past' using errcode = '22023';
  end if;
  if not exists (select 1 from public.sub_services s where s.id = p_sub_service_id and s.is_deleted = false and s.is_active is not false) then
    raise exception 'This service is not available' using errcode = '22023';
  end if;

  -- Task numbers are T-YY-NNNN. One caller at a time so two screens cannot take the same number.
  perform pg_advisory_xact_lock(hashtext('tff.task_number'));
  v_prefix := 'T-' || to_char(now(), 'YY') || '-';
  select coalesce(max(regexp_replace(task_number, '^.*-', '')::integer), 0)
    into v_max
  from public.tasks
  where is_deleted = false and task_number ~ ('^' || v_prefix || '[0-9]+$');

  select coalesce(is_billable, false), per_gst_registration into v_billable, v_per from public.sub_services where id = p_sub_service_id;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_client := (r->>'client_id')::uuid;
    v_reg := nullif(r->>'registration_id', '')::uuid;
    v_assignee := nullif(r->>'assigned_to', '')::uuid;
    v_title := r->>'title';

    begin
      if not exists (
        select 1 from public.client_sub_services css
        join public.clients cl on cl.id = css.client_id and cl.is_deleted = false
        where css.client_id = v_client and css.sub_service_id = p_sub_service_id and css.is_active is not false
      ) then
        v_failed := v_failed || jsonb_build_object('client_id', v_client, 'registration_id', v_reg, 'reason', 'This client is not linked to the service');
        continue;
      end if;

      if not public.gst_registration_open(v_client, v_reg, v_per) then
        v_failed := v_failed || jsonb_build_object('client_id', v_client, 'registration_id', v_reg, 'reason', 'This GST registration is closed or is not this client''s');
        continue;
      end if;

      if v_assignee is null then
        v_failed := v_failed || jsonb_build_object('client_id', v_client, 'registration_id', v_reg, 'reason', 'Choose someone to assign');
        continue;
      end if;
      if not exists (
        select 1 from public.users_profile u
        where u.id = v_assignee and u.is_active is not false and u.role in ('admin', 'team')
      ) then
        v_failed := v_failed || jsonb_build_object('client_id', v_client, 'registration_id', v_reg, 'reason', 'The assignee is not an active team member');
        continue;
      end if;

      if exists (
        select 1 from public.tasks t
        where t.client_id = v_client and t.sub_service_id = p_sub_service_id
          and t.period_key = p_period_key and t.is_deleted = false
          and (not v_per or t.gst_registration_id is not distinct from v_reg)
      ) then
        v_failed := v_failed || jsonb_build_object('client_id', v_client, 'registration_id', v_reg, 'reason', 'This client already has a task for this period');
        continue;
      end if;

      v_max := v_max + 1;
      -- Four digits at least; lpad would cut a number past 9999.
      v_num := v_prefix || case when v_max >= 10000 then v_max::text else lpad(v_max::text, 4, '0') end;

      insert into public.tasks (
        client_id, sub_service_id, title, status, priority, assigned_to, due_date,
        period_type, period_key, period_year, period_month, period_quarter,
        is_billable, task_number, gst_registration_id
      ) values (
        v_client, p_sub_service_id, v_title, 'pending', p_priority, v_assignee, p_due_date,
        p_period_type, p_period_key, p_period_year, p_period_month, p_period_quarter,
        v_billable, v_num, v_reg
      ) returning id into v_id;

      insert into public.task_steps (task_id, step_order, title, description, is_required, guidance_notes, source_sop_step_id)
      select v_id, s.step_order, s.title, s.description, coalesce(s.is_required, true), s.guidance_notes, s.id
      from public.sub_service_sop_steps s
      where s.sub_service_id = p_sub_service_id and s.is_deleted = false
      order by s.step_order;

      insert into public.task_activity (task_id, action, field_name, new_value, changed_by)
      values (v_id, 'created', 'status', 'pending', v_uid);

      update public.compliance_calendar_events ev
      set task_id = v_id, status = 'task_created'
      where ev.client_id = v_client
        and ev.task_id is null
        and ev.is_deleted = false
        and ev.period_key = p_period_key
        and (
          ev.sub_service_id = p_sub_service_id
          or ev.rule_id in (select cr.id from public.compliance_calendar_rules cr where cr.sub_service_id = p_sub_service_id)
        );

      v_created := v_created || jsonb_build_object('client_id', v_client, 'registration_id', v_reg, 'task_id', v_id, 'task_number', v_num);
    exception when others then
      v_failed := v_failed || jsonb_build_object('client_id', v_client, 'registration_id', v_reg, 'reason', sqlerrm);
    end;
  end loop;

  insert into public.global_audit_log (action, entity_type, performed_by, details)
  values (
    'task.deadline_bulk_create', 'task', v_uid,
    jsonb_build_object(
      'sub_service_id', p_sub_service_id,
      'period_key', p_period_key,
      'due_date', p_due_date,
      'created', jsonb_array_length(v_created),
      'failed', jsonb_array_length(v_failed)
    )
  );

  return jsonb_build_object('created', v_created, 'failed', v_failed);
end;
$$;

create or replace function public.auto_create_deadline_tasks(p_sub_service_id uuid, p_period_key text, p_period_type text, p_period_year integer, p_period_month integer, p_period_quarter integer, p_due_date date, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare
  v_prefix text;
  v_max integer;
  v_billable boolean;
  r jsonb;
  v_client uuid;
  v_reg uuid;
  v_per boolean;
  v_assignee uuid;
  v_id uuid;
  v_num text;
  v_created jsonb := '[]'::jsonb;
  v_failed jsonb := '[]'::jsonb;
begin
  if p_period_key is null or p_due_date is null or p_due_date < current_date then
    raise exception 'A period and a due date that has not passed are required' using errcode = '22023';
  end if;
  select coalesce(s.is_billable, false), s.per_gst_registration into v_billable, v_per
  from public.sub_services s
  where s.id = p_sub_service_id and s.auto_create and s.is_deleted = false and s.is_active is not false;
  if not found then
    raise exception 'This service does not create its own tasks' using errcode = '22023';
  end if;

  -- The same lock as create_deadline_tasks, so two callers cannot take one number.
  perform pg_advisory_xact_lock(hashtext('tff.task_number'));
  v_prefix := 'T-' || to_char(now(), 'YY') || '-';
  select coalesce(max(regexp_replace(task_number, '^.*-', '')::integer), 0) into v_max
  from public.tasks
  where is_deleted = false and task_number ~ ('^' || v_prefix || '[0-9]+$');

  for r in select * from jsonb_array_elements(p_rows) loop
    v_client := (r->>'client_id')::uuid;
    v_reg := nullif(r->>'registration_id', '')::uuid;
    v_assignee := nullif(r->>'assigned_to', '')::uuid;
    begin
      if not exists (
        select 1 from public.client_sub_services css
        join public.clients cl on cl.id = css.client_id and cl.is_deleted = false
        where css.client_id = v_client and css.sub_service_id = p_sub_service_id and css.is_active is not false
      ) then
        v_failed := v_failed || jsonb_build_object('client_id', v_client, 'registration_id', v_reg, 'reason', 'This client is not linked to the service');
        continue;
      end if;
      if not public.gst_registration_open(v_client, v_reg, v_per) then
        v_failed := v_failed || jsonb_build_object('client_id', v_client, 'registration_id', v_reg, 'reason', 'This GST registration is closed or is not this client''s');
        continue;
      end if;
      if v_assignee is null or not exists (
        select 1 from public.users_profile u where u.id = v_assignee and u.is_active is not false and u.role in ('admin', 'team')
      ) then
        v_failed := v_failed || jsonb_build_object('client_id', v_client, 'registration_id', v_reg, 'reason', 'The assignee is not an active team member');
        continue;
      end if;
      -- Deleted and cancelled tasks count too: someone decided this client does not need one.
      if exists (
        select 1 from public.tasks t
        where t.client_id = v_client and t.sub_service_id = p_sub_service_id and t.period_key = p_period_key
          and (not v_per or t.gst_registration_id is not distinct from v_reg)
      ) then
        v_failed := v_failed || jsonb_build_object('client_id', v_client, 'registration_id', v_reg, 'reason', 'This client already had a task for this period');
        continue;
      end if;

      v_max := v_max + 1;
      v_num := v_prefix || case when v_max >= 10000 then v_max::text else lpad(v_max::text, 4, '0') end;

      insert into public.tasks (
        client_id, sub_service_id, title, status, priority, assigned_to, due_date,
        period_type, period_key, period_year, period_month, period_quarter, is_billable, task_number, gst_registration_id
      ) values (
        v_client, p_sub_service_id, r->>'title', 'pending', 'medium', v_assignee, p_due_date,
        p_period_type, p_period_key, p_period_year, p_period_month, p_period_quarter, v_billable, v_num, v_reg
      ) returning id into v_id;

      insert into public.task_steps (task_id, step_order, title, description, is_required, guidance_notes, source_sop_step_id)
      select v_id, s.step_order, s.title, s.description, coalesce(s.is_required, true), s.guidance_notes, s.id
      from public.sub_service_sop_steps s
      where s.sub_service_id = p_sub_service_id and s.is_deleted = false
      order by s.step_order;

      insert into public.task_activity (task_id, action, field_name, new_value, changed_by)
      values (v_id, 'created', 'status', 'pending', null);

      v_created := v_created || jsonb_build_object('client_id', v_client, 'registration_id', v_reg, 'task_id', v_id, 'task_number', v_num, 'assigned_to', v_assignee);
    exception when others then
      v_failed := v_failed || jsonb_build_object('client_id', v_client, 'registration_id', v_reg, 'reason', sqlerrm);
    end;
  end loop;

  insert into public.global_audit_log (action, entity_type, entity_id, performed_by, details)
  values ('task.auto_create', 'sub_service', p_sub_service_id, null, jsonb_build_object(
    'period_key', p_period_key, 'due_date', p_due_date, 'created', jsonb_array_length(v_created), 'failed', jsonb_array_length(v_failed)));

  return jsonb_build_object('created', v_created, 'failed', v_failed);
end;
$$;

create or replace function public.previous_task_assignees(p_sub_service_id uuid, p_period_type text, p_period_key text, p_client_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $$
declare
  v_uid uuid := auth.uid();
  v_role text := (select current_user_role());
  v_all boolean;
begin
  if v_uid is null or v_role is null or v_role not in ('admin', 'team') then
    raise exception 'You do not have permission to do this' using errcode = '42501';
  end if;
  v_all := v_role = 'admin'
    or user_has_capability('compliance.generate_tasks')
    or user_has_capability('tasks.create')
    or user_has_capability('tasks.assign');

  return coalesce((
    select jsonb_agg(to_jsonb(x))
    from (
      -- Keys of one period type sort in date order (2026-10; FY2026-27-Q2).
      select distinct on (t.client_id, t.gst_registration_id) t.client_id, t.gst_registration_id as registration_id, t.assigned_to as user_id, t.period_key
      from public.tasks t
      where t.client_id = any (p_client_ids)
        and t.sub_service_id = p_sub_service_id
        and t.period_type = p_period_type
        and t.period_key collate "C" < p_period_key collate "C"
        and t.assigned_to is not null
        and t.is_deleted = false
        and (v_all or exists (
          select 1 from public.team_client_assignment a
          where a.team_user_id = v_uid and a.client_id = t.client_id
        ))
      order by t.client_id, t.gst_registration_id, t.period_key collate "C" desc, t.created_at desc
    ) x
  ), '[]'::jsonb);
end;
$$;

-- Clients who already use a PAN, for the "is this a separate business" question. Names are shown only of clients the
-- person may see; the count includes the others, so nobody is told a PAN is free when it is not.
create or replace function public.clients_with_pan(p_pan text, p_except uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_role text := (select current_user_role());
  v_all boolean;
begin
  if v_uid is null or not (v_role = 'admin' or (v_role = 'team' and (user_has_capability('clients.create') or user_has_capability('clients.edit')))) then
    raise exception 'You do not have permission to do this' using errcode = '42501';
  end if;
  v_all := v_role = 'admin' or user_has_capability('clients.read.all');
  return (
    select jsonb_build_object('count', count(*), 'names', coalesce(jsonb_agg(c.business_name order by c.business_name)
      filter (where v_all or exists (select 1 from public.team_client_assignment a where a.team_user_id = v_uid and a.client_id = c.id)), '[]'::jsonb))
    from public.clients c where c.pan = upper(btrim(p_pan)) and c.is_deleted = false and c.id is distinct from p_except
  );
end;
$$;
revoke all on function public.clients_with_pan(text, uuid) from public, anon;
grant execute on function public.clients_with_pan(text, uuid) to authenticated;

commit;
