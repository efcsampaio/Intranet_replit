UPDATE public.clientes_ixc
SET prefixo_nap = substring(login_pppoe from '^ca_(\d+)')
WHERE login_pppoe ~* '^ca_\d+'
  AND prefixo_nap IS DISTINCT FROM substring(login_pppoe from '^ca_(\d+)');