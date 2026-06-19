
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  -- Server-side (service role / edge functions) has no auth.uid(): allow.
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  -- Admins can change anything
  IF public.is_admin(auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'not_allowed: role is immutable for non-admin users';
  END IF;

  IF NEW.is_leader IS DISTINCT FROM OLD.is_leader THEN
    RAISE EXCEPTION 'not_allowed: is_leader is immutable for non-admin users';
  END IF;

  IF NEW.team_id IS DISTINCT FROM OLD.team_id THEN
    RAISE EXCEPTION 'not_allowed: team_id is immutable for non-admin users';
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'not_allowed: user_id is immutable';
  END IF;

  RETURN NEW;
END;
$function$;
