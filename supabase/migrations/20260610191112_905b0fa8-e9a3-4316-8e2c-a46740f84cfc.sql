
-- ============ FASE 0: Opt-out + throttle ============

CREATE TABLE public.crm_optout (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  phone TEXT NOT NULL UNIQUE,
  reason TEXT,
  source TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_crm_optout_phone ON public.crm_optout(phone);

GRANT SELECT, INSERT ON public.crm_optout TO authenticated;
GRANT ALL ON public.crm_optout TO service_role;

ALTER TABLE public.crm_optout ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read optout"
  ON public.crm_optout FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Service role manages optout"
  ON public.crm_optout FOR ALL TO service_role
  USING (true) WITH CHECK (true);


CREATE TABLE public.crm_outbound_log (
  id BIGSERIAL PRIMARY KEY,
  phone TEXT NOT NULL,
  queue_key TEXT,
  function_name TEXT,
  sent_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_crm_outbound_log_phone_time ON public.crm_outbound_log(phone, sent_at DESC);
CREATE INDEX idx_crm_outbound_log_sent_at ON public.crm_outbound_log(sent_at DESC);

GRANT SELECT ON public.crm_outbound_log TO authenticated;
GRANT ALL ON public.crm_outbound_log TO service_role;

ALTER TABLE public.crm_outbound_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read outbound log"
  ON public.crm_outbound_log FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Service role writes outbound log"
  ON public.crm_outbound_log FOR ALL TO service_role
  USING (true) WITH CHECK (true);


-- ============ FASE 1: Catálogo K2Talks ============

CREATE TABLE public.k2talks_queues (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  persona_name TEXT NOT NULL,
  persona_role TEXT,
  allowed_roles TEXT[] NOT NULL DEFAULT '{admin}',
  conversations_table TEXT NOT NULL,
  messages_table TEXT NOT NULL,
  send_function TEXT NOT NULL,
  route_path TEXT,
  icon TEXT,
  color TEXT,
  active BOOLEAN NOT NULL DEFAULT true,
  is_default BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT ON public.k2talks_queues TO authenticated;
GRANT ALL ON public.k2talks_queues TO service_role;

ALTER TABLE public.k2talks_queues ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated read queues"
  ON public.k2talks_queues FOR SELECT TO authenticated
  USING (active = true);

CREATE POLICY "Service role manages queues"
  ON public.k2talks_queues FOR ALL TO service_role
  USING (true) WITH CHECK (true);


-- Seeds: filas atuais
INSERT INTO public.k2talks_queues
  (key, name, description, persona_name, persona_role, allowed_roles,
   conversations_table, messages_table, send_function, route_path, icon, color, is_default)
VALUES
  ('k2cob', 'K2Cob', 'Cobrança ativa — recuperação de clientes em atraso',
   'Isabela', 'cobranca', ARRAY['admin','cobranca','supervisor'],
   'k2cob_conversations', 'k2cob_messages', 'k2cob-send-message',
   '/k2cob', 'Headset', '#06b6d4', true),
  ('retencao_final', 'Retenção Final', 'Última chance antes do cancelamento definitivo',
   'Elis', 'retencao', ARRAY['admin','retencao','comercial'],
   'retencao_final_alvo', 'client_outreach_log', 'retencao-final-handoff',
   '/crm?tab=retencao-final', 'ShieldCheck', '#f59e0b', false);
