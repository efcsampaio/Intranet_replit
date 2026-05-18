UPDATE public.clientes_ixc
SET prefixo_nap = (regexp_match(login_pppoe, '^ca_(\d+)'))[1]
WHERE login_pppoe ~* '^ca_\d+';