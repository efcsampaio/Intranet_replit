ALTER TABLE public.profiles DISABLE TRIGGER USER;
UPDATE public.profiles
  SET role = 'comercial'::app_role,
      extra_sidebar_items = ARRAY['crm']::text[],
      extra_permissions   = ARRAY['crm','crm_winback_only']::text[]
WHERE email = 'analia.freitas@k2network.com.br';
ALTER TABLE public.profiles ENABLE TRIGGER USER;

DELETE FROM public.user_roles
WHERE user_id = (SELECT user_id FROM public.profiles WHERE email = 'analia.freitas@k2network.com.br')
  AND role = 'noc'::app_role;

INSERT INTO public.user_roles (user_id, role)
SELECT user_id, 'comercial'::app_role FROM public.profiles WHERE email = 'analia.freitas@k2network.com.br'
ON CONFLICT (user_id, role) DO NOTHING;