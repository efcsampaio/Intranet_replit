-- 1) Unificar is_admin para usar user_roles (mesma fonte de has_role)
CREATE OR REPLACE FUNCTION public.is_admin(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = 'admin'::app_role
  )
$$;

-- 2) Restringir políticas de escrita do bucket bot-audio a authenticated
DO $$
DECLARE
  pol record;
BEGIN
  FOR pol IN
    SELECT policyname, cmd
    FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND 'public' = ANY(roles)
      AND (
        qual ILIKE '%bot-audio%' OR with_check ILIKE '%bot-audio%'
      )
      AND cmd IN ('INSERT','UPDATE','DELETE')
  LOOP
    EXECUTE format('ALTER POLICY %I ON storage.objects TO authenticated', pol.policyname);
  END LOOP;
END $$;