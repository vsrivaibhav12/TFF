-- Lists and numbers the firm can change itself: follow-up outcomes, how bills are sent and chased, how payments come in,
-- the age bands on the Billing pages, and a few day counts.
--
-- What is stored on a bill does not change: an outcome of the firm's own is saved as the built-in one it means, with its
-- own name beside it. So the checks on bills, the Tally sync and analytics see exactly what they saw before.
-- An empty table means today's values. Only adds. Safe to run again.
begin;

create table if not exists public.firm_settings (
  key         text primary key check (key in ('outcomes', 'channels', 'modes', 'bands', 'follow_up_days', 'remind_days', 'soon_days')),
  value       jsonb not null check (pg_column_size(value) < 20000),
  updated_by  uuid references public.users_profile(id) on delete set null,
  updated_at  timestamptz not null default now()
);

alter table public.firm_settings enable row level security;
revoke all on public.firm_settings from anon;
revoke delete, truncate on public.firm_settings from authenticated;
grant select, insert, update on public.firm_settings to authenticated;

drop policy if exists firm_settings_read on public.firm_settings;
create policy firm_settings_read on public.firm_settings for select to authenticated using ((select current_user_role()) in ('admin', 'team'));
drop policy if exists firm_settings_add on public.firm_settings;
create policy firm_settings_add on public.firm_settings for insert to authenticated with check ((select current_user_role()) = 'admin');
drop policy if exists firm_settings_change on public.firm_settings;
create policy firm_settings_change on public.firm_settings for update to authenticated using ((select current_user_role()) = 'admin') with check ((select current_user_role()) = 'admin');

commit;
