CREATE OR REPLACE FUNCTION public.k2cob_funnel_30d()
RETURNS TABLE(bucket_key text, acionados int, interagiram int, solucionados int, evoluiram int)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH outreach_events AS (
    SELECT
      o.ixc_contract_id,
      o.bucket_key,
      MIN(o.sent_at) AS sent_at,
      MIN(o.replied_at) FILTER (WHERE o.replied_at IS NOT NULL) AS replied_at
    FROM public.k2cob_outreach o
    WHERE o.sent_at >= now() - interval '30 days'
    GROUP BY o.ixc_contract_id, o.bucket_key
  ),
  message_first_outbound AS (
    SELECT
      c.ixc_contract_id,
      public.k2cob_bucket_key(a.status_label, a.dias_atraso) AS bucket_key,
      MIN(m.created_at) AS sent_at
    FROM public.k2cob_conversations c
    JOIN public.k2cob_messages m ON m.conversation_id = c.id
    JOIN public.k2cob_contratos_alvo a ON a.ixc_contract_id = c.ixc_contract_id
    WHERE c.ixc_contract_id IS NOT NULL
      AND c.ixc_contract_id <> ''
      AND m.direction = 'outbound'
      AND m.created_at >= now() - interval '30 days'
    GROUP BY c.ixc_contract_id, a.status_label, a.dias_atraso
  ),
  message_events AS (
    SELECT
      mo.ixc_contract_id,
      mo.bucket_key,
      mo.sent_at,
      MIN(mi.created_at) FILTER (WHERE mi.created_at >= mo.sent_at) AS replied_at
    FROM message_first_outbound mo
    LEFT JOIN public.k2cob_conversations ci ON ci.ixc_contract_id = mo.ixc_contract_id
    LEFT JOIN public.k2cob_messages mi
      ON mi.conversation_id = ci.id
     AND mi.direction = 'inbound'
     AND mi.created_at >= now() - interval '30 days'
    WHERE mo.bucket_key IS NOT NULL
    GROUP BY mo.ixc_contract_id, mo.bucket_key, mo.sent_at
  ),
  events AS (
    SELECT * FROM outreach_events
    UNION ALL
    SELECT * FROM message_events
  ),
  per_contract AS (
    SELECT
      ixc_contract_id,
      bucket_key,
      MIN(sent_at) AS sent_at,
      MIN(replied_at) FILTER (WHERE replied_at IS NOT NULL) AS replied_at
    FROM events
    WHERE bucket_key IS NOT NULL
      AND sent_at IS NOT NULL
    GROUP BY ixc_contract_id, bucket_key
  ),
  enriched AS (
    SELECT
      p.*,
      c.status_label AS cur_status,
      public.k2cob_bucket_key(c.status_label, c.dias_atraso) AS cur_bucket
    FROM per_contract p
    LEFT JOIN public.k2cob_contratos_alvo c ON c.ixc_contract_id = p.ixc_contract_id
  )
  SELECT
    bucket_key,
    COUNT(DISTINCT ixc_contract_id)::int AS acionados,
    COUNT(DISTINCT ixc_contract_id) FILTER (WHERE replied_at IS NOT NULL)::int AS interagiram,
    COUNT(DISTINCT ixc_contract_id) FILTER (WHERE cur_status IS NULL)::int AS solucionados,
    COUNT(DISTINCT ixc_contract_id) FILTER (
      WHERE cur_bucket IS NOT NULL
        AND public.k2cob_bucket_order(cur_bucket) > public.k2cob_bucket_order(bucket_key)
    )::int AS evoluiram
  FROM enriched
  GROUP BY bucket_key;
$$;