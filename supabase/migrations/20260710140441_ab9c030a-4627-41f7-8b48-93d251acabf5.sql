
DROP MATERIALIZED VIEW IF EXISTS public.atlas_metrics_by_template CASCADE;

CREATE MATERIALIZED VIEW public.atlas_metrics_by_template AS
WITH sent AS (
  SELECT
    e.campaign_lead_id,
    e.campaign_id,
    e.created_at,
    e.payload
  FROM public.atlas_campaign_events e
  WHERE e.event_type = 'pilot_sent'
),
base AS (
  SELECT
    COALESCE(
      NULLIF(s.payload->>'template',''),
      t.meta_name,
      'unknown'
    ) AS template,
    s.campaign_lead_id,
    l.current_stage,
    l.attempts,
    (l.lead_ref->>'cpf') AS cpf,
    c.source_nap_id
  FROM sent s
  JOIN public.atlas_campaign_leads l ON l.id = s.campaign_lead_id
  JOIN public.atlas_campaigns c ON c.id = s.campaign_id
  LEFT JOIN public.atlas_wa_templates t ON t.id = c.template_id
),
enriched AS (
  SELECT
    b.*,
    o.status  AS opp_status,
    o.handoff_at,
    o.converted_at
  FROM base b
  LEFT JOIN public.atlas_opportunities o
    ON o.cpf = b.cpf AND o.nap_id = b.source_nap_id
)
SELECT
  template,
  COUNT(*)::bigint AS disparos,
  COUNT(*) FILTER (WHERE current_stage IN ('entregue','interagiu','venceu'))::bigint AS entregues,
  COUNT(*) FILTER (WHERE current_stage = 'interagiu')::bigint AS respondidos,
  COUNT(*) FILTER (WHERE opp_status = 'QUALIFICADO_PARA_HANDOFF' OR handoff_at IS NOT NULL)::bigint AS qualificados,
  COUNT(*) FILTER (WHERE opp_status = 'CLIENTE' OR converted_at IS NOT NULL)::bigint AS clientes,
  now() AS computed_at
FROM enriched
GROUP BY template;

CREATE UNIQUE INDEX atlas_metrics_by_template_pk
  ON public.atlas_metrics_by_template(template);

REVOKE ALL ON public.atlas_metrics_by_template FROM anon, authenticated;
GRANT SELECT ON public.atlas_metrics_by_template TO service_role;

REFRESH MATERIALIZED VIEW public.atlas_metrics_by_template;
