-- Task verification: a finished task waits for a check only when its service asks for one.
--
-- 1. Until now every finished task was marked as waiting, whether or not its service needed a check, and there was no
--    screen to check it. Those tasks are closed off, so the new "To check" list starts empty.
-- 2. The database decides who may verify: an admin, or a team member with the "Verify finished tasks" access who did not
--    do the task. A team member also cannot quietly mark a waiting task as not needing a check.
--
-- Safe to run more than once: the clean-up only touches tasks finished before the trigger below existed.

begin;

do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'guard_task_verification' and tgrelid = 'public.tasks'::regclass) then
    update public.tasks set verification_status = 'not_required'
    where status = 'completed' and verification_status = 'pending';
  end if;
end $$;

create or replace function public.guard_task_verification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- The server's own jobs and migrations have no signed-in person.
  if auth.uid() is null or current_user_role() = 'admin' then return new; end if;

  if (new.is_verified and old.is_verified is distinct from true)
     or (new.verification_status = 'verified' and old.verification_status is distinct from 'verified') then
    if not user_has_capability('verify_tasks') then
      raise exception 'You do not have permission to verify tasks' using errcode = '42501';
    end if;
    if old.assigned_to = auth.uid() or new.assigned_to = auth.uid()
       or exists (select 1 from public.task_assignees a where a.task_id = new.id and a.user_id = auth.uid()) then
      raise exception 'Someone else needs to check this task' using errcode = '42501';
    end if;
  elsif old.status = 'completed' and new.status = 'completed'
     and old.verification_status = 'pending' and new.verification_status = 'not_required' then
    raise exception 'This task is waiting for a check' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_task_verification on public.tasks;
create trigger guard_task_verification before update on public.tasks
  for each row execute function public.guard_task_verification();

commit;
