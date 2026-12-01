-- Payroll, part three.
--   payroll_settings.holiday_list   named holidays (public or office); every one is a paid day. Sundays are always off in code.
--   payroll_leave_plans             leave policies the firm drafts: days each month, carry forward, leave year start
--   payroll_profiles.leave_plan_id  the plan a person follows (their own allowance applies when it is empty)
-- Super admin only, like the rest of payroll.

alter table public.payroll_settings add column if not exists holiday_list jsonb not null default '[]'::jsonb;
-- Carry over any dates saved earlier as plain holidays.
update public.payroll_settings
   set holiday_list = coalesce((select jsonb_agg(jsonb_build_object('date', d::text, 'name', 'Holiday', 'kind', 'office') order by d) from unnest(holidays) as d), '[]'::jsonb)
 where holiday_list = '[]'::jsonb and coalesce(array_length(holidays, 1), 0) > 0;
-- Sunday is always a day off, so it is not stored as a weekly off.
update public.payroll_settings set weekly_offs = array_remove(weekly_offs, 0);

create table if not exists public.payroll_leave_plans (
  id                uuid primary key default extensions.uuid_generate_v4(),
  name              text not null check (length(btrim(name)) > 0),
  monthly_allowance numeric(4,1) not null default 0 check (monthly_allowance >= 0),
  carry_forward     boolean not null default false,
  carry_cap         numeric(4,1) check (carry_cap is null or carry_cap >= 0),
  year_start_month  integer not null default 4 check (year_start_month between 1 and 12),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  updated_by        uuid references public.users_profile(id)
);
create unique index if not exists payroll_leave_plans_name_idx on public.payroll_leave_plans (lower(btrim(name)));

alter table public.payroll_profiles add column if not exists leave_plan_id uuid references public.payroll_leave_plans(id) on delete set null;

alter table public.payroll_leave_plans enable row level security;
revoke all on table public.payroll_leave_plans from anon, public;
grant select, insert, update, delete on table public.payroll_leave_plans to authenticated;
grant all on table public.payroll_leave_plans to service_role;
drop policy if exists payroll_leave_plans_super_admin on public.payroll_leave_plans;
create policy payroll_leave_plans_super_admin on public.payroll_leave_plans for all to authenticated
  using (public.current_user_is_prime_admin()) with check (public.current_user_is_prime_admin());
