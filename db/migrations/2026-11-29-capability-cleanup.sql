-- Remove grants of capabilities that no longer exist.
--
--   documents.view      was never enforced anywhere
--   promote_to_admin    only a super admin promotes or demotes admins; admins pass every capability
--                       check, so the capability protected nothing
--
-- Apply before deploying the code that removes them. Safe to run more than once.

begin;

delete from public.staff_role_template_capabilities where capability in ('documents.view', 'promote_to_admin');
delete from public.staff_capabilities where capability in ('documents.view', 'promote_to_admin');

commit;
