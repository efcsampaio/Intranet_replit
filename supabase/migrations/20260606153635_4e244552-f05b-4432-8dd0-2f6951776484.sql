
ALTER TABLE public.profiles DISABLE TRIGGER USER;
UPDATE public.profiles SET role='cobranca', must_change_password=true
WHERE email IN ('estefanny.vilena@k2network.com.br','cinthya.rodrigues@k2network.com.br','claudia.santos@k2network.com.br','debora.marques@k2network.com.br','kauane.melo@k2network.com.br');
ALTER TABLE public.profiles ENABLE TRIGGER USER;
