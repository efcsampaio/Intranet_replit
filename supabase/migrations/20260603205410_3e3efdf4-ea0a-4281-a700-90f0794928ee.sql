
ALTER TABLE public.profiles DISABLE TRIGGER USER;
UPDATE public.profiles SET role = 'admin' WHERE email = 'danilo.fagundes@k2network.com.br';
ALTER TABLE public.profiles ENABLE TRIGGER USER;
INSERT INTO public.user_roles (user_id, role)
SELECT user_id, 'admin'::app_role FROM public.profiles WHERE email = 'danilo.fagundes@k2network.com.br'
ON CONFLICT (user_id, role) DO NOTHING;
DELETE FROM public.user_roles
WHERE role = 'supervisor'
  AND user_id = (SELECT user_id FROM public.profiles WHERE email = 'danilo.fagundes@k2network.com.br');
