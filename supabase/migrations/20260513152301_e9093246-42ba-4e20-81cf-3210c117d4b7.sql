
-- Seed NOC permissions: only "vendas" (Comercial) and "agenda-instalacoes" (Agenda)
INSERT INTO public.role_permissions (role, sidebar_items, dashboard_cards)
VALUES ('noc'::public.app_role, ARRAY['vendas','agenda-instalacoes'], ARRAY[]::TEXT[])
ON CONFLICT (role) DO UPDATE
SET sidebar_items = EXCLUDED.sidebar_items;

-- Ensure agenda-instalacoes is present in sidebar of existing roles that should keep seeing it
UPDATE public.role_permissions
SET sidebar_items = (
  SELECT ARRAY(SELECT DISTINCT unnest(sidebar_items || ARRAY['agenda-instalacoes']))
)
WHERE role IN ('admin'::public.app_role, 'comercial'::public.app_role, 'suporte'::public.app_role);
