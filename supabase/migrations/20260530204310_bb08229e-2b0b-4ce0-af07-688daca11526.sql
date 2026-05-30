UPDATE public.k2cob_contratos_alvo a
SET client_name = c.nome
FROM public.clientes_ixc c
WHERE c.id_cliente::text = a.ixc_client_id
  AND c.nome IS NOT NULL
  AND c.nome <> ''
  AND (a.client_name IS NULL OR a.client_name LIKE 'Cliente #%');