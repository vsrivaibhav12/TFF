-- Payroll, part two.
--   payroll_adjustments   one-off pay changes for a person and month (bonus, advance recovery); super admin only
--   payroll_runs          a person may now read their own finalised payslip (read only, nothing else)

create table if not exists public.payroll_adjustments (
  id         uuid primary key default extensions.uuid_generate_v4(),
  user_id    uuid not null references public.users_profile(id) on delete cascade,
  month      text not null check (month ~ '^\d{4}-\d{2}$'),
  label      text not null check (length(btrim(label)) > 0),
  kind       text not null check (kind in ('addition', 'deduction')),
  amount     numeric(12,2) not null check (amount > 0),
  note       text not null default '',
  created_by uuid references public.users_profile(id),
  created_at timestamptz not null default now()
);
create index if not exists payroll_adjustments_month_idx on public.payroll_adjustments (month, user_id);

alter table public.payroll_adjustments enable row level security;
revoke all on table public.payroll_adjustments from anon, public;
grant select, insert, update, delete on table public.payroll_adjustments to authenticated;
grant all on table public.payroll_adjustments to service_role;

drop policy if exists payroll_adjustments_super_admin on public.payroll_adjustments;
create policy payroll_adjustments_super_admin on public.payroll_adjustments for all to authenticated
  using (public.current_user_is_prime_admin()) with check (public.current_user_is_prime_admin());

-- A person reads only their own finalised payslip. Drafts are never stored in payroll_runs, so a draft is never visible.
drop policy if exists payroll_runs_own_read on public.payroll_runs;
create policy payroll_runs_own_read on public.payroll_runs for select to authenticated
  using (user_id = (select auth.uid()));
