INSERT INTO public.user_roles (user_id, role)
SELECT user_id, role FROM public.profiles
WHERE role = 'noc'
ON CONFLICT DO NOTHING;