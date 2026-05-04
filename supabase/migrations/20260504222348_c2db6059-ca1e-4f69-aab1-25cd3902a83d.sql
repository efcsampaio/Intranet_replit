
UPDATE public.churn_campaigns cc
SET status_winback = sub.new_status,
    ultimo_contato_em = COALESCE(cc.ultimo_contato_em, now())
FROM (
  SELECT cc.id,
    CASE
      WHEN cc.handoff_sent_at IS NOT NULL THEN 'em_negociacao'
      WHEN l.return_window = 'nunca' OR (l.signals->>'explicitly_refused_return')::boolean = true THEN 'sem_interesse'
      WHEN l.engagement_level IN ('quente','muito_quente')
           OR (l.signals->>'showed_openness_to_return')::boolean = true
           OR l.return_window = 'agora'
           OR COALESCE(l.return_probability,0) >= 60 THEN 'interesse'
      ELSE 'respondeu'
    END AS new_status
  FROM public.churn_campaigns cc
  JOIN public.client_outreach_log l ON l.campaign_id = cc.id
  WHERE cc.status_winback IN ('acionado','nao_acionado')
) sub
WHERE cc.id = sub.id;
