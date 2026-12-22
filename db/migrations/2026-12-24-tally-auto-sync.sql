-- Automatic Tally sync, and the fee part of each sales invoice (for profit by client).
-- A small program on the Tally PC posts a snapshot with a secret key. Only a fingerprint (SHA-256) of the key is stored.
-- Super admin only, like every other Tally table.

create table if not exists public.tally_sync_keys (
  id              uuid primary key default gen_random_uuid(),
  key_hash        text not null unique,
  created_by      uuid not null references public.users_profile(id),
  created_at      timestamptz not null default now(),
  revoked_at      timestamptz,
  last_attempt_at timestamptz,
  last_ok_at      timestamptz,
  last_error      text
);
-- One working key at a time: making a new one switches the old one off.
create unique index if not exists tally_sync_keys_one_active on public.tally_sync_keys ((true)) where revoked_at is null;

alter table public.tally_sync_keys enable row level security;
revoke all on table public.tally_sync_keys from anon, public, authenticated;
grant select, insert, update on table public.tally_sync_keys to authenticated;
grant all on table public.tally_sync_keys to service_role;
drop policy if exists tally_sync_keys_super_admin on public.tally_sync_keys;
create policy tally_sync_keys_super_admin on public.tally_sync_keys for all to authenticated
  using (public.current_user_is_prime_admin()) with check (public.current_user_is_prime_admin());

alter table public.tally_sync_runs drop constraint if exists tally_sync_runs_source_check;
alter table public.tally_sync_runs add constraint tally_sync_runs_source_check check (source in ('upload', 'live', 'scheduled'));

-- The part of an invoice booked to income, without GST or recovered expenses. Null until a sync reads it.
alter table public.tally_invoices add column if not exists fee numeric(14,2);
