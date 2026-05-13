UPDATE public.role_permissions
SET sidebar_items = (
  SELECT ARRAY(SELECT DISTINCT unnest(sidebar_items || ARRAY['gamificacao']))
)
WHERE role IN ('admin'::public.app_role, 'comercial'::public.app_role, 'suporte'::public.app_role);