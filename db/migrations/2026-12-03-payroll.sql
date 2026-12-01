-- Payroll (super admin only).
--   payroll_settings   one row: weekly offs, holidays and the firm's default pay rules
--   payroll_profiles   per person: monthly pay, leave allowance, hours target, deduction switch and own rules
--   payroll_runs       a finalised month for one person, stored as the payslip that was agreed
-- Nobody but a super admin can read or write any of it, admins included.

create table if not exists public.payroll_settings (
  id            boolean primary key default true check (id),
  weekly_offs   integer[] not null default '{0}',
  holidays      date[] not null default '{}',
  default_rules jsonb not null default '[]'::jsonb,
  updated_at    timestamptz not null default now(),
  updated_by    uuid references public.users_profile(id)
);
insert into public.payroll_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.payroll_profiles (
  user_id                 uuid primary key references public.users_profile(id) on delete cascade,
  monthly_pay             numeric(12,2) not null default 0 check (monthly_pay >= 0),
  day_basis               text not null default 'calendar' check (day_basis in ('calendar', 'working', 'fixed30')),
  hours_per_day           numeric(4,2) not null default 8 check (hours_per_day > 0 and hours_per_day <= 24),
  monthly_hours_target    numeric(6,2) check (monthly_hours_target is null or monthly_hours_target >= 0),
  monthly_leave_allowance numeric(4,1) not null default 0 check (monthly_leave_allowance >= 0),
  deductions_apply        boolean not null default true,
  use_default_rules       boolean not null default true,
  rules                   jsonb not null default '[]'::jsonb,
  updated_at              timestamptz not null default now(),
  updated_by              uuid references public.users_profile(id)
);

create table if not exists public.payroll_runs (
  id           uuid primary key default extensions.uuid_generate_v4(),
  user_id      uuid not null references public.users_profile(id) on delete cascade,
  month        text not null check (month ~ '^\d{4}-\d{2}$'),
  net          numeric(12,2) not null,
  snapshot     jsonb not null,
  finalised_by uuid references public.users_profile(id),
  finalised_at timestamptz not null default now(),
  unique (user_id, month)
);
create index if not exists payroll_runs_month_idx on public.payroll_runs (month);

alter table public.payroll_settings enable row level security;
alter table public.payroll_profiles enable row level security;
alter table public.payroll_runs enable row level security;
revoke all on table public.payroll_settings, public.payroll_profiles, public.payroll_runs from anon, public;
grant select, insert, update, delete on table public.payroll_settings, public.payroll_profiles, public.payroll_runs to authenticated;
grant all on table public.payroll_settings, public.payroll_profiles, public.payroll_runs to service_role;

drop policy if exists payroll_settings_super_admin on public.payroll_settings;
create policy payroll_settings_super_admin on public.payroll_settings for all to authenticated
  using (public.current_user_is_prime_admin()) with check (public.current_user_is_prime_admin());
drop policy if exists payroll_profiles_super_admin on public.payroll_profiles;
create policy payroll_profiles_super_admin on public.payroll_profiles for all to authenticated
  using (public.current_user_is_prime_admin()) with check (public.current_user_is_prime_admin());
drop policy if exists payroll_runs_super_admin on public.payroll_runs;
create policy payroll_runs_super_admin on public.payroll_runs for all to authenticated
  using (public.current_user_is_prime_admin()) with check (public.current_user_is_prime_admin());
