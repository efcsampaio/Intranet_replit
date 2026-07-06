
-- Enums
DO $$ BEGIN
  CREATE TYPE public.atlas_insight_category AS ENUM ('comercial','campanhas','financeiro','infraestrutura','expansao','churn','operacional','executivo');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.atlas_insight_priority AS ENUM ('critica','alta','media','baixa');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.atlas_insight_status AS ENUM ('novo','visto','em_andamento','concluido','ignorado','expirado');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.atlas_insight_impact AS ENUM ('receita_alta','receita_media','reducao_churn','economia_operacional','baixo');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.atlas_insight_source AS ENUM ('rule_engine','ai','manual');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.atlas_action_status AS ENUM ('pendente','em_andamento','concluida','descartada');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- update_updated_at helper (reuse if exists)
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

-- =========================
-- atlas_insights
-- =========================
CREATE TABLE public.atlas_insights (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'k2',
  categoria public.atlas_insight_category NOT NULL,
  prioridade public.atlas_insight_priority NOT NULL,
  status public.atlas_insight_status NOT NULL DEFAULT 'novo',
  titulo TEXT NOT NULL,
  descricao TEXT,
  impacto public.atlas_insight_impact NOT NULL DEFAULT 'baixo',
  confianca INTEGER NOT NULL DEFAULT 50 CHECK (confianca BETWEEN 0 AND 100),
  modulo TEXT NOT NULL DEFAULT 'copilot',
  origem public.atlas_insight_source NOT NULL DEFAULT 'rule_engine',
  rule_key TEXT NOT NULL,
  entity_ref JSONB NOT NULL DEFAULT '{}'::jsonb,
  acao_recomendada JSONB NOT NULL DEFAULT '[]'::jsonb,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  expires_at TIMESTAMPTZ,
  dismissed_by UUID,
  dismissed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE ON public.atlas_insights TO authenticated;
GRANT ALL ON public.atlas_insights TO service_role;
ALTER TABLE public.atlas_insights ENABLE ROW LEVEL SECURITY;

CREATE UNIQUE INDEX atlas_insights_active_rule_uidx
  ON public.atlas_insights (tenant_id, rule_key)
  WHERE status NOT IN ('concluido','ignorado','expirado');
CREATE INDEX atlas_insights_tenant_priority_idx
  ON public.atlas_insights (tenant_id, prioridade, created_at DESC);
CREATE INDEX atlas_insights_status_idx
  ON public.atlas_insights (tenant_id, status);

CREATE POLICY "atlas_insights_select_auth" ON public.atlas_insights
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "atlas_insights_update_auth" ON public.atlas_insights
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

CREATE TRIGGER atlas_insights_updated_at
  BEFORE UPDATE ON public.atlas_insights
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- =========================
-- atlas_actions
-- =========================
CREATE TABLE public.atlas_actions (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'k2',
  insight_id UUID REFERENCES public.atlas_insights(id) ON DELETE SET NULL,
  titulo TEXT NOT NULL,
  descricao TEXT,
  prioridade public.atlas_insight_priority NOT NULL DEFAULT 'media',
  modulo TEXT NOT NULL DEFAULT 'copilot',
  assigned_to UUID,
  due_at TIMESTAMPTZ,
  status public.atlas_action_status NOT NULL DEFAULT 'pendente',
  result_metric JSONB NOT NULL DEFAULT '{}'::jsonb,
  target_url TEXT,
  executed_at TIMESTAMPTZ,
  executed_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE ON public.atlas_actions TO authenticated;
GRANT ALL ON public.atlas_actions TO service_role;
ALTER TABLE public.atlas_actions ENABLE ROW LEVEL SECURITY;

CREATE INDEX atlas_actions_tenant_status_idx
  ON public.atlas_actions (tenant_id, status, prioridade, created_at DESC);

CREATE POLICY "atlas_actions_select_auth" ON public.atlas_actions
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "atlas_actions_update_auth" ON public.atlas_actions
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

CREATE TRIGGER atlas_actions_updated_at
  BEFORE UPDATE ON public.atlas_actions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- =========================
-- atlas_timeline_events
-- =========================
CREATE TABLE public.atlas_timeline_events (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'k2',
  event_type TEXT NOT NULL,
  titulo TEXT NOT NULL,
  descricao TEXT,
  entity_ref JSONB NOT NULL DEFAULT '{}'::jsonb,
  modulo TEXT NOT NULL DEFAULT 'copilot',
  severity TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info','warn','success','error')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT ON public.atlas_timeline_events TO authenticated;
GRANT ALL ON public.atlas_timeline_events TO service_role;
ALTER TABLE public.atlas_timeline_events ENABLE ROW LEVEL SECURITY;

CREATE INDEX atlas_timeline_events_tenant_created_idx
  ON public.atlas_timeline_events (tenant_id, created_at DESC);

CREATE POLICY "atlas_timeline_select_auth" ON public.atlas_timeline_events
  FOR SELECT TO authenticated USING (true);

-- =========================
-- atlas_copilot_runs (telemetria)
-- =========================
CREATE TABLE public.atlas_copilot_runs (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id TEXT NOT NULL DEFAULT 'k2',
  run_type TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  insights_generated INTEGER NOT NULL DEFAULT 0,
  insights_updated INTEGER NOT NULL DEFAULT 0,
  errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT ON public.atlas_copilot_runs TO authenticated;
GRANT ALL ON public.atlas_copilot_runs TO service_role;
ALTER TABLE public.atlas_copilot_runs ENABLE ROW LEVEL SECURITY;

CREATE INDEX atlas_copilot_runs_started_idx
  ON public.atlas_copilot_runs (tenant_id, started_at DESC);

CREATE POLICY "atlas_copilot_runs_select_auth" ON public.atlas_copilot_runs
  FOR SELECT TO authenticated USING (true);
