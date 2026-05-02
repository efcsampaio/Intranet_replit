-- Enums para classificações
DO $$ BEGIN
  CREATE TYPE public.outreach_engagement_level AS ENUM ('frio', 'morno', 'quente', 'muito_quente');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE public.outreach_sentiment AS ENUM ('revoltado', 'chateado', 'neutro', 'receptivo', 'saudoso');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE public.outreach_return_window AS ENUM ('agora', '30d', '90d', '6m_plus', 'nunca');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE public.outreach_type AS ENUM ('winback', 'followup', 'remarketing');
EXCEPTION WHEN duplicate_object THEN null; END $$;

DO $$ BEGIN
  CREATE TYPE public.outreach_next_status AS ENUM ('pending_review', 'approved', 'rejected', 'executed', 'none');
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- Tabela principal
CREATE TABLE IF NOT EXISTS public.client_outreach_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

  -- identificação
  ixc_client_id text NOT NULL,
  ixc_contract_id text,
  phone text NOT NULL,
  client_name text,
  conversation_id uuid,
  campaign_id uuid,

  -- tipo / janela
  outreach_type public.outreach_type NOT NULL DEFAULT 'winback',
  triggered_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  last_client_message_at timestamptz,

  -- resumo
  summary text,
  client_response_summary text,
  message_count integer DEFAULT 0,

  -- classificações IA
  engagement_level public.outreach_engagement_level,
  sentiment_with_k2 public.outreach_sentiment,
  return_probability integer CHECK (return_probability IS NULL OR (return_probability >= 0 AND return_probability <= 100)),
  return_window public.outreach_return_window,
  detected_churn_reason text,
  main_objections jsonb DEFAULT '[]'::jsonb,
  current_provider text,
  provider_disclosed boolean NOT NULL DEFAULT false,
  signals jsonb DEFAULT '{}'::jsonb,

  -- sugestão de re-acionamento
  next_contact_suggested_at timestamptz,
  next_contact_reason text,
  next_contact_status public.outreach_next_status NOT NULL DEFAULT 'pending_review',
  reviewed_by uuid,
  reviewed_at timestamptz,
  review_notes text,

  -- metadados
  ai_model text,
  generated_by text NOT NULL DEFAULT 'ai_auto',
  raw_ai_payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Índices úteis
CREATE INDEX IF NOT EXISTS idx_outreach_log_client ON public.client_outreach_log (ixc_client_id);
CREATE INDEX IF NOT EXISTS idx_outreach_log_phone ON public.client_outreach_log (phone);
CREATE INDEX IF NOT EXISTS idx_outreach_log_conversation ON public.client_outreach_log (conversation_id);
CREATE INDEX IF NOT EXISTS idx_outreach_log_next_status ON public.client_outreach_log (next_contact_status, next_contact_suggested_at);
CREATE INDEX IF NOT EXISTS idx_outreach_log_triggered ON public.client_outreach_log (triggered_at DESC);
CREATE INDEX IF NOT EXISTS idx_outreach_log_return_window ON public.client_outreach_log (return_window, return_probability DESC);

-- Trigger updated_at
DROP TRIGGER IF EXISTS trg_outreach_log_updated_at ON public.client_outreach_log;
CREATE TRIGGER trg_outreach_log_updated_at
  BEFORE UPDATE ON public.client_outreach_log
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- RLS
ALTER TABLE public.client_outreach_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can read outreach log" ON public.client_outreach_log;
CREATE POLICY "Admins can read outreach log"
  ON public.client_outreach_log FOR SELECT
  TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS "Admins can insert outreach log" ON public.client_outreach_log;
CREATE POLICY "Admins can insert outreach log"
  ON public.client_outreach_log FOR INSERT
  TO authenticated
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS "Admins can update outreach log" ON public.client_outreach_log;
CREATE POLICY "Admins can update outreach log"
  ON public.client_outreach_log FOR UPDATE
  TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

DROP POLICY IF EXISTS "Admins can delete outreach log" ON public.client_outreach_log;
CREATE POLICY "Admins can delete outreach log"
  ON public.client_outreach_log FOR DELETE
  TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role));