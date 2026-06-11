ALTER TABLE public.profiles DISABLE TRIGGER USER;

UPDATE public.profiles SET role='admin', updated_at=now()
 WHERE user_id='1161b08f-f3c2-4e8d-84dd-b31bb6a46b60';

ALTER TABLE public.profiles ENABLE TRIGGER USER;

DELETE FROM public.user_roles WHERE user_id='1161b08f-f3c2-4e8d-84dd-b31bb6a46b60';
INSERT INTO public.user_roles (user_id, role)
VALUES ('1161b08f-f3c2-4e8d-84dd-b31bb6a46b60', 'admin')
ON CONFLICT DO NOTHING;