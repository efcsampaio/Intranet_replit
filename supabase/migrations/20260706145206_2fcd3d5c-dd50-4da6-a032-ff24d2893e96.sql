
-- ============ ENUMS ============
DO $$ BEGIN
  CREATE TYPE public.atlas_funnel_stage AS ENUM (
    'selecionado','disparo_simulado','falha','entregue','interagiu',
    'venceu','parou_interagir','sem_interacao_48h','reimpacto_agendado',
    'perdido','opt_out'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.atlas_campaign_status AS ENUM (
    'draft','ready','running','paused','finished','archived'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.atlas_lead_status AS ENUM ('pending','active','won','lost','opt_out');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.atlas_flow_status AS ENUM ('draft','active','archived');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.atlas_flow_step_type AS ENUM ('send_template','wait','branch','assign_human','end');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.atlas_wa_template_status AS ENUM ('approved','pending','disabled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============ FLOWS ============
CREATE TABLE IF NOT EXISTS public.atlas_flows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL DEFAULT 'k2',
  name text NOT NULL,
  description text,
  status public.atlas_flow_status NOT NULL DEFAULT 'draft',
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.atlas_flows TO authenticated;
GRANT ALL ON public.atlas_flows TO service_role;
ALTER TABLE public.atlas_flows ENABLE ROW LEVEL SECURITY;
CREATE POLICY "authenticated read flows" ON public.atlas_flows FOR SELECT TO authenticated USING (true);

CREATE TABLE IF NOT EXISTS public.atlas_flow_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id uuid NOT NULL REFERENCES public.atlas_flows(id) ON DELETE CASCADE,
  step_order int NOT NULL,
  step_type public.atlas_flow_step_type NOT NULL,
  template_id uuid,
  wait_hours int,
  condition jsonb,
  next_step_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.atlas_flow_steps TO authenticated;
GRANT ALL ON public.atlas_flow_steps TO service_role;
ALTER TABLE public.atlas_flow_steps ENABLE ROW LEVEL SECURITY;
CREATE POLICY "authenticated read flow_steps" ON public.atlas_flow_steps FOR SELECT TO authenticated USING (true);
CREATE INDEX IF NOT EXISTS idx_atlas_flow_steps_flow ON public.atlas_flow_steps(flow_id, step_order);

-- ============ WA TEMPLATES ============
CREATE TABLE IF NOT EXISTS public.atlas_wa_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL DEFAULT 'k2',
  meta_name text NOT NULL,
  language text NOT NULL DEFAULT 'pt_BR',
  category text,
  body_preview text,
  variables jsonb NOT NULL DEFAULT '[]'::jsonb,
  status public.atlas_wa_template_status NOT NULL DEFAULT 'approved',
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(tenant_id, meta_name, language)
);
GRANT SELECT ON public.atlas_wa_templates TO authenticated;
GRANT ALL ON public.atlas_wa_templates TO service_role;
ALTER TABLE public.atlas_wa_templates ENABLE ROW LEVEL SECURITY;
CREATE POLICY "authenticated read wa_templates" ON public.atlas_wa_templates FOR SELECT TO authenticated USING (true);

-- ============ CAMPAIGNS ============
CREATE TABLE IF NOT EXISTS public.atlas_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL DEFAULT 'k2',
  name text NOT NULL,
  source text NOT NULL DEFAULT 'radar_nap',
  source_nap_id text,
  status public.atlas_campaign_status NOT NULL DEFAULT 'draft',
  flow_id uuid REFERENCES public.atlas_flows(id) ON DELETE SET NULL,
  template_id uuid REFERENCES public.atlas_wa_templates(id) ON DELETE SET NULL,
  assigned_to uuid,
  rules jsonb NOT NULL DEFAULT '{}'::jsonb,
  metrics_cache jsonb NOT NULL DEFAULT '{}'::jsonb,
  dry_run boolean NOT NULL DEFAULT true,
  created_by uuid,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.atlas_campaigns TO authenticated;
GRANT ALL ON public.atlas_campaigns TO service_role;
ALTER TABLE public.atlas_campaigns ENABLE ROW LEVEL SECURITY;
CREATE POLICY "authenticated read campaigns" ON public.atlas_campaigns FOR SELECT TO authenticated USING (true);
CREATE INDEX IF NOT EXISTS idx_atlas_campaigns_status ON public.atlas_campaigns(status);
CREATE INDEX IF NOT EXISTS idx_atlas_campaigns_source_nap ON public.atlas_campaigns(source_nap_id);

-- ============ CAMPAIGN LEADS ============
CREATE TABLE IF NOT EXISTS public.atlas_campaign_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.atlas_campaigns(id) ON DELETE CASCADE,
  address_key text,
  lead_ref jsonb NOT NULL DEFAULT '{}'::jsonb,
  phone text,
  whatsapp text,
  current_stage public.atlas_funnel_stage NOT NULL DEFAULT 'selecionado',
  status public.atlas_lead_status NOT NULL DEFAULT 'pending',
  assigned_to uuid,
  last_interaction_at timestamptz,
  next_action_at timestamptz,
  attempts int NOT NULL DEFAULT 0,
  fail_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.atlas_campaign_leads TO authenticated;
GRANT ALL ON public.atlas_campaign_leads TO service_role;
ALTER TABLE public.atlas_campaign_leads ENABLE ROW LEVEL SECURITY;
CREATE POLICY "authenticated read campaign_leads" ON public.atlas_campaign_leads FOR SELECT TO authenticated USING (true);
CREATE INDEX IF NOT EXISTS idx_atlas_campaign_leads_campaign ON public.atlas_campaign_leads(campaign_id);
CREATE INDEX IF NOT EXISTS idx_atlas_campaign_leads_stage ON public.atlas_campaign_leads(current_stage);
CREATE INDEX IF NOT EXISTS idx_atlas_campaign_leads_next ON public.atlas_campaign_leads(next_action_at) WHERE next_action_at IS NOT NULL;

-- ============ CAMPAIGN EVENTS ============
CREATE TABLE IF NOT EXISTS public.atlas_campaign_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id uuid NOT NULL REFERENCES public.atlas_campaigns(id) ON DELETE CASCADE,
  campaign_lead_id uuid REFERENCES public.atlas_campaign_leads(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.atlas_campaign_events TO authenticated;
GRANT ALL ON public.atlas_campaign_events TO service_role;
ALTER TABLE public.atlas_campaign_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "authenticated read campaign_events" ON public.atlas_campaign_events FOR SELECT TO authenticated USING (true);
CREATE INDEX IF NOT EXISTS idx_atlas_campaign_events_campaign ON public.atlas_campaign_events(campaign_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_atlas_campaign_events_lead ON public.atlas_campaign_events(campaign_lead_id, created_at DESC);

-- ============ updated_at trigger (reuse if exists) ============
CREATE OR REPLACE FUNCTION public.atlas_maestro_touch_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

DO $$ BEGIN
  CREATE TRIGGER trg_atlas_campaigns_updated BEFORE UPDATE ON public.atlas_campaigns
    FOR EACH ROW EXECUTE FUNCTION public.atlas_maestro_touch_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TRIGGER trg_atlas_campaign_leads_updated BEFORE UPDATE ON public.atlas_campaign_leads
    FOR EACH ROW EXECUTE FUNCTION public.atlas_maestro_touch_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TRIGGER trg_atlas_flows_updated BEFORE UPDATE ON public.atlas_flows
    FOR EACH ROW EXECUTE FUNCTION public.atlas_maestro_touch_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TRIGGER trg_atlas_flow_steps_updated BEFORE UPDATE ON public.atlas_flow_steps
    FOR EACH ROW EXECUTE FUNCTION public.atlas_maestro_touch_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TRIGGER trg_atlas_wa_templates_updated BEFORE UPDATE ON public.atlas_wa_templates
    FOR EACH ROW EXECUTE FUNCTION public.atlas_maestro_touch_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
