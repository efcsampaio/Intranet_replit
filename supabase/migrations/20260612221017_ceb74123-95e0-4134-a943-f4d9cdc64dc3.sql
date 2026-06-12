UPDATE public.k2cob_contratos_alvo a
SET client_name = c.nome
FROM public.clientes_ixc c
WHERE a.client_name ~ '^Cliente #[0-9]+$'
  AND c.id_cliente::text = a.ixc_client_id
  AND c.nome IS NOT NULL
  AND length(btrim(c.nome)) > 0;

UPDATE public.k2cob_conversations k
SET client_name = c.nome
FROM public.clientes_ixc c
WHERE k.client_name ~ '^Cliente #[0-9]+$'
  AND c.id_cliente::text = k.ixc_client_id
  AND c.nome IS NOT NULL
  AND length(btrim(c.nome)) > 0;