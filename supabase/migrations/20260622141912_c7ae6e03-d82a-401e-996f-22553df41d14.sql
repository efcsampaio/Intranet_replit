UPDATE public.k2cob_contratos_alvo ca
SET client_name = ci.nome
FROM public.clientes_ixc ci
WHERE ca.client_name LIKE 'Cliente #%'
  AND ci.id_cliente::text = ca.ixc_client_id
  AND ci.nome IS NOT NULL
  AND length(btrim(ci.nome)) > 0;

UPDATE public.k2cob_conversations cv
SET client_name = ci.nome
FROM public.clientes_ixc ci
WHERE cv.client_name LIKE 'Cliente #%'
  AND ci.id_cliente::text = split_part(cv.client_name, '#', 2)
  AND ci.nome IS NOT NULL
  AND length(btrim(ci.nome)) > 0;

UPDATE public.k2cob_conversations cv
SET client_name = ca.client_name
FROM public.k2cob_contratos_alvo ca
WHERE cv.client_name LIKE 'Cliente #%'
  AND ca.ixc_contract_id = cv.ixc_contract_id
  AND ca.client_name IS NOT NULL
  AND ca.client_name NOT LIKE 'Cliente #%';