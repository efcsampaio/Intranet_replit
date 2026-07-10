
-- =========================================================================
-- Kommo CRM Integration — schema
-- =========================================================================

-- ---------- kommo_leads ---------------------------------------------------
CREATE TABLE public.kommo_leads (
  id BIGINT PRIMARY KEY,                       -- id do lead no Kommo
  name TEXT,
  pipeline_id BIGINT,
  status_id BIGINT,
  responsible_user_id BIGINT,
  price NUMERIC,
  tags TEXT[] DEFAULT '{}',
  source TEXT,                                 -- whatsapp/facebook/instagram/etc (derivado)
  is_deleted BOOLEAN NOT NULL DEFAULT false,
  created_at_kommo TIMESTAMPTZ,
  updated_at_kommo TIMESTAMPTZ,
  closed_at_kommo TIMESTAMPTZ,
  raw JSONB NOT NULL DEFAULT '{}'::jsonb,
  sync_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_kommo_leads_updated ON public.kommo_leads(updated_at_kommo DESC);
CREATE INDEX idx_kommo_leads_pipeline ON public.kommo_leads(pipeline_id, status_id);
CREATE INDEX idx_kommo_leads_source ON public.kommo_leads(source);

GRANT SELECT ON public.kommo_leads TO authenticated;
GRANT ALL ON public.kommo_leads TO service_role;
ALTER TABLE public.kommo_leads ENABLE ROW LEVEL SECURITY;
CREATE POLICY "authenticated read kommo_leads"
  ON public.kommo_leads FOR SELECT TO authenticated USING (true);

-- ---------- kommo_contacts ------------------------------------------------
CREATE TABLE public.kommo_contacts (
  id BIGINT PRIMARY KEY,                       -- id do contato no Kommo
  lead_id BIGINT REFERENCES public.kommo_leads(id) ON DELETE CASCADE,
  name TEXT,
  first_name TEXT,
  last_name TEXT,
  phone TEXT,
  phone_e164 TEXT,
  email TEXT,
  responsible_user_id BIGINT,
  raw JSONB NOT NULL DEFAULT '{}'::jsonb,
  sync_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_kommo_contacts_lead ON public.kommo_contacts(lead_id);
CREATE INDEX idx_kommo_contacts_phone ON public.kommo_contacts(phone_e164);

GRANT SELECT ON public.kommo_contacts TO authenticated;
GRANT ALL ON public.kommo_contacts TO service_role;
ALTER TABLE public.kommo_contacts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "authenticated read kommo_contacts"
  ON public.kommo_contacts FOR SELECT TO authenticated USING (true);

-- ---------- kommo_messages ------------------------------------------------
CREATE TABLE public.kommo_messages (
  id TEXT PRIMARY KEY,                         -- id da mensagem no Kommo (chat)
  lead_id BIGINT REFERENCES public.kommo_leads(id) ON DELETE CASCADE,
  contact_id BIGINT REFERENCES public.kommo_contacts(id) ON DELETE SET NULL,
  chat_id TEXT,
  direction TEXT CHECK (direction IN ('inbound','outbound')),
  channel TEXT,                                -- whatsapp/facebook/instagram
  author_name TEXT,
  content TEXT,
  media_url TEXT,
  sent_at TIMESTAMPTZ,
  raw JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_kommo_messages_lead_sent ON public.kommo_messages(lead_id, sent_at DESC);

GRANT SELECT ON public.kommo_messages TO authenticated;
GRANT ALL ON public.kommo_messages TO service_role;
ALTER TABLE public.kommo_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "authenticated read kommo_messages"
  ON public.kommo_messages FOR SELECT TO authenticated USING (true);

-- ---------- kommo_sync_runs ----------------------------------------------
CREATE TABLE public.kommo_sync_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job TEXT NOT NULL,                           -- poll-leads / poll-messages / reconcile
  window_from TIMESTAMPTZ,
  window_to TIMESTAMPTZ,
  fetched INT NOT NULL DEFAULT 0,
  inserted INT NOT NULL DEFAULT 0,
  updated INT NOT NULL DEFAULT 0,
  errors INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'running',      -- running/ok/error
  error_msg TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX idx_kommo_sync_runs_job_time ON public.kommo_sync_runs(job, started_at DESC);

GRANT SELECT ON public.kommo_sync_runs TO authenticated;
GRANT ALL ON public.kommo_sync_runs TO service_role;
ALTER TABLE public.kommo_sync_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "authenticated read kommo_sync_runs"
  ON public.kommo_sync_runs FOR SELECT TO authenticated USING (true);

-- ---------- kommo_opportunities ------------------------------------------
CREATE TABLE public.kommo_opportunities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id BIGINT NOT NULL UNIQUE REFERENCES public.kommo_leads(id) ON DELETE CASCADE,
  status_elis TEXT NOT NULL DEFAULT 'novo'
    CHECK (status_elis IN ('novo','aquecendo','qualificado','pronto_para_venda','handoff','vendido','perdido','reabordar')),
  intent_score INT NOT NULL DEFAULT 0,
  channel TEXT,
  pipeline_id BIGINT,
  status_id BIGINT,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_action_at TIMESTAMPTZ,
  next_action_at TIMESTAMPTZ,
  last_customer_msg_at TIMESTAMPTZ,             -- para janela 24h Meta
  attempts INT NOT NULL DEFAULT 0,
  handoff_owner_id UUID REFERENCES auth.users(id),
  handoff_at TIMESTAMPTZ,
  reason_lost TEXT,
  notes TEXT,
  raw JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_kommo_opps_status ON public.kommo_opportunities(status_elis);
CREATE INDEX idx_kommo_opps_next_action ON public.kommo_opportunities(next_action_at)
  WHERE status_elis IN ('novo','aquecendo','qualificado','reabordar');

GRANT SELECT, UPDATE ON public.kommo_opportunities TO authenticated;
GRANT ALL ON public.kommo_opportunities TO service_role;
ALTER TABLE public.kommo_opportunities ENABLE ROW LEVEL SECURITY;

CREATE POLICY "authenticated read kommo_opportunities"
  ON public.kommo_opportunities FOR SELECT TO authenticated USING (true);

CREATE POLICY "admins manage kommo_opportunities"
  ON public.kommo_opportunities FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- ---------- triggers updated_at ------------------------------------------
CREATE OR REPLACE FUNCTION public.kommo_touch_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;

CREATE TRIGGER trg_kommo_leads_touch BEFORE UPDATE ON public.kommo_leads
  FOR EACH ROW EXECUTE FUNCTION public.kommo_touch_updated_at();
CREATE TRIGGER trg_kommo_contacts_touch BEFORE UPDATE ON public.kommo_contacts
  FOR EACH ROW EXECUTE FUNCTION public.kommo_touch_updated_at();
CREATE TRIGGER trg_kommo_opps_touch BEFORE UPDATE ON public.kommo_opportunities
  FOR EACH ROW EXECUTE FUNCTION public.kommo_touch_updated_at();
