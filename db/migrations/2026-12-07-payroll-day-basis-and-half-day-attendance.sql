-- A day of pay is now one rule for everyone: monthly pay over working days plus paid holidays. The stored basis is no longer read.
update public.payroll_profiles set day_basis = 'working' where day_basis <> 'working';
alter table public.payroll_profiles alter column day_basis set default 'working';

-- Attendance can be marked as a half day. Payroll counts it as half present and half leave.
alter table public.attendance_logs drop constraint if exists attendance_logs_status_check;
alter table public.attendance_logs add constraint attendance_logs_status_check
  check (status = any (array['present'::text, 'absent'::text, 'leave'::text, 'work_from_home'::text, 'half_day'::text]));
