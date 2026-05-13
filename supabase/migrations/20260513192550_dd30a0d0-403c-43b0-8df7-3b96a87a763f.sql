UPDATE public.role_permissions
SET sidebar_items = ARRAY['home','agenda-instalacoes'],
    dashboard_cards = ARRAY['kpis_comercial']
WHERE role = 'noc';

INSERT INTO public.role_permissions (role, sidebar_items, dashboard_cards)
SELECT 'noc', ARRAY['home','agenda-instalacoes'], ARRAY['kpis_comercial']
WHERE NOT EXISTS (SELECT 1 FROM public.role_permissions WHERE role = 'noc');