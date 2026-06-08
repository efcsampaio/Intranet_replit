ALTER TABLE public.profiles DISABLE TRIGGER USER;

UPDATE public.profiles
SET role = 'cobranca'::app_role
WHERE email IN (
  'kauane.cristina@k2network.com.br',
  'thamires.sousa@k2network.com.br',
  'tamires.oliveira@k2network.com.br'
);

ALTER TABLE public.profiles ENABLE TRIGGER USER;

INSERT INTO public.user_roles (user_id, role)
SELECT p.user_id, 'cobranca'::app_role
FROM public.profiles p
WHERE p.email IN (
  'kauane.cristina@k2network.com.br',
  'thamires.sousa@k2network.com.br',
  'tamires.oliveira@k2network.com.br'
)
ON CONFLICT (user_id, role) DO NOTHING;