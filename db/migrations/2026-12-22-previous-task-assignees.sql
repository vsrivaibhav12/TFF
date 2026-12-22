-- Who had each client's task for the period before this one, so the same person can be suggested again.
--
-- Read-only. A function, because someone who creates tasks may not be able to read other people's tasks.
-- It returns only a person and a period, and only for clients the caller may create tasks for: every client
-- for admins and people with a task-creating capability, otherwise the caller's own assigned clients.
--
-- Safe to run more than once. The code works without it (nothing is suggested), so either order is fine.

begin;

create or replace function public.previous_task_assignees(
  p_sub_service_id uuid,
  p_period_type text,
  p_period_key text,
  p_client_ids uuid[]
)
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
      select distinct on (t.client_id) t.client_id, t.assigned_to as user_id, t.period_key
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
      order by t.client_id, t.period_key collate "C" desc, t.created_at desc
    ) x
  ), '[]'::jsonb);
end;
$$;

revoke all on function public.previous_task_assignees(uuid, text, text, uuid[]) from public, anon;
grant execute on function public.previous_task_assignees(uuid, text, text, uuid[]) to authenticated;

commit;
