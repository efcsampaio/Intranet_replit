
ALTER TABLE public.profiles DISABLE TRIGGER USER;
UPDATE public.profiles SET role='cobranca', must_change_password=true
WHERE email IN ('amanda.almeida@k2network.com.br','alex.dias@k2network.com.br','gabrielly.souza@k2network.com.br','ana.lima@k2network.com.br','matheus.garcia@k2network.com.br','jhonatan.alexandre@k2network.com.br');
ALTER TABLE public.profiles ENABLE TRIGGER USER;

INSERT INTO public.user_roles (user_id, role)
SELECT user_id, 'cobranca'::app_role FROM public.profiles
WHERE email IN ('amanda.almeida@k2network.com.br','alex.dias@k2network.com.br','gabrielly.souza@k2network.com.br','ana.lima@k2network.com.br','matheus.garcia@k2network.com.br','jhonatan.alexandre@k2network.com.br')
ON CONFLICT (user_id, role) DO NOTHING;
