-- Two super admins.
--
-- The firm has two owners, Mithuna and Vaibhav, and the seed script and the super-admin screens
-- already treat both as prime admins. A unique index allowed only one row with is_prime_admin = true,
-- so Vaibhav could not be marked. Replace it with a plain (non-unique) index and mark Vaibhav.
--
-- Safe to run more than once. Nothing in the app assumes a single prime admin.

begin;

drop index if exists public.idx_users_profile_one_prime_admin;

update public.users_profile
set is_prime_admin = true
where lower(email) = 'vaibhav@svmd.in'
  and role = 'admin'
  and coalesce(is_deleted, false) = false;

commit;
