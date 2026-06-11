INSERT INTO public.role_permissions (role, sidebar_items, dashboard_cards)
VALUES ('pap'::app_role, ARRAY['home','vendas'], ARRAY['kpis_comercial'])
ON CONFLICT (role) DO UPDATE
SET sidebar_items = EXCLUDED.sidebar_items,
    dashboard_cards = EXCLUDED.dashboard_cards;

ALTER TABLE public.profiles DISABLE TRIGGER USER;
UPDATE public.profiles
SET role = 'pap'::app_role
WHERE email IN (
  'shirlei.amaral@k2network.com.br',
  'douglas.gimenes@k2network.com.br',
  'jean.dias@k2network.com.br',
  'kelly.santos@k2network.com.br',
  'ordilei.melo@k2network.com.br'
);
ALTER TABLE public.profiles ENABLE TRIGGER USER;