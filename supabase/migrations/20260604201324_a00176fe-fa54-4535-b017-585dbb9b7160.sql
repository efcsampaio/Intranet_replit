WITH ativos AS (
  SELECT DISTINCT ON (c.id) c.id, ci.data_ativacao
  FROM public.churn_campaigns c
  JOIN public.clientes_ixc ci ON ci.id_cliente::text = c.ixc_client_id
  WHERE c.responded_at IS NOT NULL
    AND c.status_winback <> 'recuperado'
    AND upper(coalesce(ci.status_internet,'')) = 'A'
    AND ci.data_ativacao IS NOT NULL
    AND ci.data_ativacao >= c.cancellation_date
  ORDER BY c.id, ci.data_ativacao DESC
)
UPDATE public.churn_campaigns cc
SET status_winback = 'recuperado',
    status = 'converted',
    recuperado_em = COALESCE(cc.recuperado_em, now()),
    recuperado_origem = 'ixc_verificado',
    converted_at = COALESCE(cc.converted_at, now()),
    updated_at = now()
FROM ativos a
WHERE cc.id = a.id;