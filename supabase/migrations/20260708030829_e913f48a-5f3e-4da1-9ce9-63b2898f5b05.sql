
-- ============================================================
-- L1: MATERIALIZED VIEWS
-- Base de fato: atlas_campaign_events(pilot_sent) + atlas_campaign_leads
-- + atlas_campaigns + atlas_wa_templates + atlas_opportunities (por CPF)
-- ============================================================

-- View 1: métricas por template
CREATE MATERIALIZED VIEW IF NOT EXISTS public.atlas_metrics_by_template AS
WITH sent AS (
  SELECT
    e.campaign_lead_id,
    e.campaign_id,
    e.created_at
  FROM public.atlas_campaign_events e
  WHERE e.event_type = 'pilot_sent'
),
base AS (
  SELECT
    COALESCE(t.meta_name, 'unknown') AS template,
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

CREATE UNIQUE INDEX IF NOT EXISTS atlas_metrics_by_template_pk
  ON public.atlas_metrics_by_template(template);

-- View 2: métricas por horário (fuso SP)
CREATE MATERIALIZED VIEW IF NOT EXISTS public.atlas_metrics_by_horario AS
WITH sent AS (
  SELECT
    e.campaign_lead_id,
    e.campaign_id,
    e.created_at
  FROM public.atlas_campaign_events e
  WHERE e.event_type = 'pilot_sent'
),
base AS (
  SELECT
    EXTRACT(HOUR FROM (s.created_at AT TIME ZONE 'America/Sao_Paulo'))::int AS horario,
    s.campaign_lead_id,
    l.current_stage,
    (l.lead_ref->>'cpf') AS cpf,
    c.source_nap_id
  FROM sent s
  JOIN public.atlas_campaign_leads l ON l.id = s.campaign_lead_id
  JOIN public.atlas_campaigns c ON c.id = s.campaign_id
),
enriched AS (
  SELECT b.*, o.status AS opp_status, o.handoff_at, o.converted_at
  FROM base b
  LEFT JOIN public.atlas_opportunities o
    ON o.cpf = b.cpf AND o.nap_id = b.source_nap_id
)
SELECT
  horario,
  COUNT(*)::bigint AS disparos,
  COUNT(*) FILTER (WHERE current_stage IN ('entregue','interagiu','venceu'))::bigint AS entregues,
  COUNT(*) FILTER (WHERE current_stage = 'interagiu')::bigint AS respondidos,
  COUNT(*) FILTER (WHERE opp_status = 'QUALIFICADO_PARA_HANDOFF' OR handoff_at IS NOT NULL)::bigint AS qualificados,
  COUNT(*) FILTER (WHERE opp_status = 'CLIENTE' OR converted_at IS NOT NULL)::bigint AS clientes,
  now() AS computed_at
FROM enriched
GROUP BY horario;

CREATE UNIQUE INDEX IF NOT EXISTS atlas_metrics_by_horario_pk
  ON public.atlas_metrics_by_horario(horario);

-- View 3: métricas por número de tentativa
CREATE MATERIALIZED VIEW IF NOT EXISTS public.atlas_metrics_by_tentativa AS
WITH sent AS (
  SELECT
    e.campaign_lead_id,
    e.campaign_id,
    e.created_at
  FROM public.atlas_campaign_events e
  WHERE e.event_type = 'pilot_sent'
),
base AS (
  SELECT
    COALESCE(l.attempts, 0)::int AS tentativa_numero,
    s.campaign_lead_id,
    l.current_stage,
    (l.lead_ref->>'cpf') AS cpf,
    c.source_nap_id
  FROM sent s
  JOIN public.atlas_campaign_leads l ON l.id = s.campaign_lead_id
  JOIN public.atlas_campaigns c ON c.id = s.campaign_id
),
enriched AS (
  SELECT b.*, o.status AS opp_status, o.handoff_at, o.converted_at
  FROM base b
  LEFT JOIN public.atlas_opportunities o
    ON o.cpf = b.cpf AND o.nap_id = b.source_nap_id
)
SELECT
  tentativa_numero,
  COUNT(*)::bigint AS disparos,
  COUNT(*) FILTER (WHERE current_stage IN ('entregue','interagiu','venceu'))::bigint AS entregues,
  COUNT(*) FILTER (WHERE current_stage = 'interagiu')::bigint AS respondidos,
  COUNT(*) FILTER (WHERE opp_status = 'QUALIFICADO_PARA_HANDOFF' OR handoff_at IS NOT NULL)::bigint AS qualificados,
  COUNT(*) FILTER (WHERE opp_status = 'CLIENTE' OR converted_at IS NOT NULL)::bigint AS clientes,
  now() AS computed_at
FROM enriched
GROUP BY tentativa_numero;

CREATE UNIQUE INDEX IF NOT EXISTS atlas_metrics_by_tentativa_pk
  ON public.atlas_metrics_by_tentativa(tentativa_numero);

-- ============================================================
-- L2: TABELA DE INTELIGÊNCIA
-- ============================================================
CREATE TABLE IF NOT EXISTS public.atlas_intelligence (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  dimensao TEXT NOT NULL CHECK (dimensao IN ('template','horario','tentativa')),
  valor TEXT NOT NULL,
  disparos BIGINT NOT NULL DEFAULT 0,
  entregues BIGINT NOT NULL DEFAULT 0,
  respondidos BIGINT NOT NULL DEFAULT 0,
  qualificados BIGINT NOT NULL DEFAULT 0,
  clientes BIGINT NOT NULL DEFAULT 0,
  taxa_entrega NUMERIC(6,4) NOT NULL DEFAULT 0,
  taxa_resposta NUMERIC(6,4) NOT NULL DEFAULT 0,
  taxa_qualificacao NUMERIC(6,4) NOT NULL DEFAULT 0,
  taxa_conversao NUMERIC(6,4) NOT NULL DEFAULT 0,
  -- Wilson score
  conversao_estimada NUMERIC(6,4) NOT NULL DEFAULT 0,
  intervalo_confianca_lower NUMERIC(6,4) NOT NULL DEFAULT 0,
  intervalo_confianca_upper NUMERIC(6,4) NOT NULL DEFAULT 0,
  tamanho_amostra BIGINT NOT NULL DEFAULT 0,
  score_confianca NUMERIC(3,2) NOT NULL DEFAULT 0,
  -- Exploração
  rank_exploitacao INT NOT NULL DEFAULT 0,
  flag_exploracao BOOLEAN NOT NULL DEFAULT false,
  percentual_exploracao NUMERIC(4,2) NOT NULL DEFAULT 0,
  -- Auditoria
  source_run_id UUID NOT NULL,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  versao INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS atlas_intelligence_lookup_idx
  ON public.atlas_intelligence (dimensao, computed_at DESC);
CREATE INDEX IF NOT EXISTS atlas_intelligence_run_idx
  ON public.atlas_intelligence (source_run_id);

GRANT SELECT ON public.atlas_intelligence TO authenticated;
GRANT ALL ON public.atlas_intelligence TO service_role;

ALTER TABLE public.atlas_intelligence ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins podem ler inteligência"
  ON public.atlas_intelligence FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Service role gerencia inteligência"
  ON public.atlas_intelligence FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);

-- ============================================================
-- CALIBRAÇÃO
-- ============================================================
CREATE TABLE IF NOT EXISTS public.atlas_intelligence_calibration (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  recommendation_id UUID REFERENCES public.atlas_intelligence(id) ON DELETE SET NULL,
  opportunity_id BIGINT,
  campaign_lead_id UUID,
  dimensao TEXT NOT NULL,
  valor TEXT NOT NULL,
  previsao NUMERIC(6,4) NOT NULL,
  realizado INT NOT NULL CHECK (realizado IN (0,1)),
  erro NUMERIC(6,4) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS atlas_calibration_rec_idx
  ON public.atlas_intelligence_calibration (recommendation_id);

GRANT SELECT ON public.atlas_intelligence_calibration TO authenticated;
GRANT ALL ON public.atlas_intelligence_calibration TO service_role;

ALTER TABLE public.atlas_intelligence_calibration ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins podem ler calibração"
  ON public.atlas_intelligence_calibration FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Service role gerencia calibração"
  ON public.atlas_intelligence_calibration FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);

-- Refresh inicial das views (idempotente)
REFRESH MATERIALIZED VIEW public.atlas_metrics_by_template;
REFRESH MATERIALIZED VIEW public.atlas_metrics_by_horario;
REFRESH MATERIALIZED VIEW public.atlas_metrics_by_tentativa;
