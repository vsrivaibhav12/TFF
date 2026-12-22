-- Recurring tasks: a service can create its own tasks when a period ends.
--
-- 1. sub_services.auto_create: off for every service until an admin turns it on (Compliance, Recurring tasks).
-- 2. auto_create_deadline_tasks: the scheduled job's way to create them. Only the server's own key may call it. It follows
--    the same steps as create_deadline_tasks (number, checklist, activity), but there is no signed-in person, so the
--    history shows "Automatic". A client who already had a task for the period is always left alone, even if that task was
--    cancelled or deleted, so a task someone removed does not come back the next morning.
--
-- Safe to run more than once. The app works without it (the switches stay disabled), so either order is fine.

begin;

alter table public.sub_services add column if not exists auto_create boolean not null default false;

create or replace function public.auto_create_deadline_tasks(
  p_sub_service_id uuid,
  p_period_key text,
  p_period_type text,
  p_period_year integer,
  p_period_month integer,
  p_period_quarter integer,
  p_due_date date,
  p_rows jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prefix text;
  v_max integer;
  v_billable boolean;
  r jsonb;
  v_client uuid;
  v_assignee uuid;
  v_id uuid;
  v_num text;
  v_created jsonb := '[]'::jsonb;
  v_failed jsonb := '[]'::jsonb;
begin
  if p_period_key is null or p_due_date is null or p_due_date < current_date then
    raise exception 'A period and a due date that has not passed are required' using errcode = '22023';
  end if;
  select coalesce(s.is_billable, false) into v_billable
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
    v_assignee := nullif(r->>'assigned_to', '')::uuid;
    begin
      if not exists (
        select 1 from public.client_sub_services css
        join public.clients cl on cl.id = css.client_id and cl.is_deleted = false
        where css.client_id = v_client and css.sub_service_id = p_sub_service_id and css.is_active is not false
      ) then
        v_failed := v_failed || jsonb_build_object('client_id', v_client, 'reason', 'This client is not linked to the service');
        continue;
      end if;
      if v_assignee is null or not exists (
        select 1 from public.users_profile u where u.id = v_assignee and u.is_active is not false and u.role in ('admin', 'team')
      ) then
        v_failed := v_failed || jsonb_build_object('client_id', v_client, 'reason', 'The assignee is not an active team member');
        continue;
      end if;
      -- Deleted and cancelled tasks count too: someone decided this client does not need one.
      if exists (
        select 1 from public.tasks t
        where t.client_id = v_client and t.sub_service_id = p_sub_service_id and t.period_key = p_period_key
      ) then
        v_failed := v_failed || jsonb_build_object('client_id', v_client, 'reason', 'This client already had a task for this period');
        continue;
      end if;

      v_max := v_max + 1;
      v_num := v_prefix || case when v_max >= 10000 then v_max::text else lpad(v_max::text, 4, '0') end;

      insert into public.tasks (
        client_id, sub_service_id, title, status, priority, assigned_to, due_date,
        period_type, period_key, period_year, period_month, period_quarter, is_billable, task_number
      ) values (
        v_client, p_sub_service_id, r->>'title', 'pending', 'medium', v_assignee, p_due_date,
        p_period_type, p_period_key, p_period_year, p_period_month, p_period_quarter, v_billable, v_num
      ) returning id into v_id;

      insert into public.task_steps (task_id, step_order, title, description, is_required, guidance_notes, source_sop_step_id)
      select v_id, s.step_order, s.title, s.description, coalesce(s.is_required, true), s.guidance_notes, s.id
      from public.sub_service_sop_steps s
      where s.sub_service_id = p_sub_service_id and s.is_deleted = false
      order by s.step_order;

      insert into public.task_activity (task_id, action, field_name, new_value, changed_by)
      values (v_id, 'created', 'status', 'pending', null);

      v_created := v_created || jsonb_build_object('client_id', v_client, 'task_id', v_id, 'task_number', v_num, 'assigned_to', v_assignee);
    exception when others then
      v_failed := v_failed || jsonb_build_object('client_id', v_client, 'reason', sqlerrm);
    end;
  end loop;

  insert into public.global_audit_log (action, entity_type, entity_id, performed_by, details)
  values ('task.auto_create', 'sub_service', p_sub_service_id, null, jsonb_build_object(
    'period_key', p_period_key, 'due_date', p_due_date, 'created', jsonb_array_length(v_created), 'failed', jsonb_array_length(v_failed)));

  return jsonb_build_object('created', v_created, 'failed', v_failed);
end;
$$;

revoke all on function public.auto_create_deadline_tasks(uuid, text, text, integer, integer, integer, date, jsonb) from public, anon, authenticated;
grant execute on function public.auto_create_deadline_tasks(uuid, text, text, integer, integer, integer, date, jsonb) to service_role;

commit;
