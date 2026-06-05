CREATE OR REPLACE FUNCTION public.k2cob_funnel_30d()
RETURNS TABLE (
  bucket_key text,
  acionados int,
  interagiram int,
  solucionados int,
  evoluiram int
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH ou AS (
    SELECT o.*,
           c.status_label AS cur_status,
           c.dias_atraso AS cur_dias,
           public.k2cob_bucket_key(c.status_label, c.dias_atraso) AS cur_bucket
      FROM public.k2cob_outreach o
      LEFT JOIN public.k2cob_contratos_alvo c ON c.ixc_contract_id = o.ixc_contract_id
     WHERE o.sent_at >= now() - interval '30 days'
  )
  SELECT
    bucket_key,
    COUNT(DISTINCT ixc_contract_id) FILTER (WHERE sent_at IS NOT NULL)::int AS acionados,
    COUNT(DISTINCT ixc_contract_id) FILTER (WHERE replied_at IS NOT NULL)::int AS interagiram,
    COUNT(DISTINCT ixc_contract_id) FILTER (WHERE cur_status IS NULL)::int AS solucionados,
    COUNT(DISTINCT ixc_contract_id) FILTER (
      WHERE cur_bucket IS NOT NULL
        AND public.k2cob_bucket_order(cur_bucket) > public.k2cob_bucket_order(bucket_key)
    )::int AS evoluiram
  FROM ou
  GROUP BY bucket_key;
$$;