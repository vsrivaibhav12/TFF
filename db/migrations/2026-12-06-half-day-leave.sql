-- Half-day leave: a request for a single date can be for half a day. Payroll counts it as 0.5 day of leave.
alter table public.leave_requests add column if not exists half_day boolean not null default false;
