-- Super admin guard on profiles.
--
-- The trigger let every admin change any profile column, so an ordinary admin could set is_prime_admin
-- on their own row, or promote and demote admins, through the API. Only a super admin may now change
-- who is a super admin, create an admin, or promote and demote admins. Everything else is unchanged:
-- service-role scripts (no JWT user) still pass, and team members are still limited as before.
--
-- Safe to run more than once. Depends on 2026-11-28-tally-sync.sql (current_user_is_prime_admin).

begin;

CREATE OR REPLACE FUNCTION public.guard_users_profile_privileged_columns()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_caller_role text;
  v_is_self boolean;
BEGIN
  -- Service role, migrations and the SQL editor have no JWT user: allow.
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  v_caller_role := public.current_user_role();

  IF TG_OP = 'INSERT' THEN
    -- Profiles are created by admins through the service-role client.
    IF v_caller_role IS DISTINCT FROM 'admin' THEN
      RAISE EXCEPTION 'Only admins can create user profiles' USING ERRCODE = '42501';
    END IF;
    -- Only a super admin may create an admin or a super admin.
    IF (NEW.role = 'admin' OR COALESCE(NEW.is_prime_admin, false)) AND NOT public.current_user_is_prime_admin() THEN
      RAISE EXCEPTION 'Only a super admin can create an admin' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;

  -- Admins keep full control.
  IF v_caller_role = 'admin' THEN
    -- Only a super admin may change who is a super admin, or promote or demote an admin.
    IF (NEW.is_prime_admin IS DISTINCT FROM OLD.is_prime_admin)
       OR (NEW.role IS DISTINCT FROM OLD.role AND (NEW.role = 'admin' OR OLD.role = 'admin')) THEN
      IF NOT public.current_user_is_prime_admin() THEN
        RAISE EXCEPTION 'Only a super admin can change admin status' USING ERRCODE = '42501';
      END IF;
    END IF;
    -- Only a super admin may deactivate, reactivate or soft-delete another admin (that is a demotion in effect).
    IF OLD.role = 'admin' AND (NEW.is_active IS DISTINCT FROM OLD.is_active OR NEW.is_deleted IS DISTINCT FROM OLD.is_deleted) THEN
      IF NOT public.current_user_is_prime_admin() THEN
        RAISE EXCEPTION 'Only a super admin can disable or remove an admin' USING ERRCODE = '42501';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- Nobody below admin may ever change these.
  IF NEW.role IS DISTINCT FROM OLD.role
     OR NEW.is_prime_admin IS DISTINCT FROM OLD.is_prime_admin
     OR NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Only an admin can change role or admin status' USING ERRCODE = '42501';
  END IF;

  v_is_self := (OLD.id = auth.uid());

  -- On their own row, non-admins may edit only harmless contact fields.
  IF v_is_self AND (
       NEW.is_active IS DISTINCT FROM OLD.is_active
    OR NEW.is_deleted IS DISTINCT FROM OLD.is_deleted
    OR NEW.is_verified IS DISTINCT FROM OLD.is_verified
    OR NEW.active_role_template_id IS DISTINCT FROM OLD.active_role_template_id
    OR NEW.reports_to IS DISTINCT FROM OLD.reports_to
    OR NEW.manager_id IS DISTINCT FROM OLD.manager_id
    OR NEW.monthly_salary IS DISTINCT FROM OLD.monthly_salary
    OR NEW.paid_leaves_per_month IS DISTINCT FROM OLD.paid_leaves_per_month
    OR NEW.geo_check_in_required IS DISTINCT FROM OLD.geo_check_in_required
  ) THEN
    RAISE EXCEPTION 'You cannot change this field on your own profile' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$function$;

commit;
