-- ============================================================================
-- CRM Module: user_roles + has_role + 10 tabelas (leads, whatsapp_*, churn_*, kb)
-- ============================================================================

-- Extensões
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- user_roles + has_role (usa app_role existente do K2 que já inclui 'admin')
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  role public.app_role NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);

ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role public.app_role)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  )
$$;

CREATE POLICY "Admins can read user_roles"
  ON public.user_roles FOR SELECT TO authenticated
  USING (public.is_admin(auth.uid()));

CREATE POLICY "Admins can manage user_roles"
  ON public.user_roles FOR ALL TO authenticated
  USING (public.is_admin(auth.uid()))
  WITH CHECK (public.is_admin(auth.uid()));

-- Backfill: copia roles de profiles para user_roles
INSERT INTO public.user_roles (user_id, role)
SELECT user_id, role FROM public.profiles
WHERE user_id IS NOT NULL
ON CONFLICT (user_id, role) DO NOTHING;

-- Trigger para manter user_roles sincronizado com profiles
CREATE OR REPLACE FUNCTION public.sync_user_role()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (TG_OP = 'INSERT') OR (TG_OP = 'UPDATE' AND OLD.role IS DISTINCT FROM NEW.role) THEN
    INSERT INTO public.user_roles (user_id, role)
    VALUES (NEW.user_id, NEW.role)
    ON CONFLICT (user_id, role) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_sync_role ON public.profiles;
CREATE TRIGGER trg_profiles_sync_role
  AFTER INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.sync_user_role();

-- ----------------------------------------------------------------------------
-- leads
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  cep TEXT NOT NULL,
  provider TEXT NOT NULL,
  plan TEXT,
  price TEXT,
  city TEXT,
  region TEXT,
  ip_owner TEXT,
  ipv4 TEXT,
  download NUMERIC,
  upload NUMERIC,
  ping NUMERIC,
  jitter NUMERIC,
  hops INTEGER,
  packet_loss NUMERIC,
  has_ipv6 BOOLEAN DEFAULT false,
  cdn_netflix BOOLEAN DEFAULT false,
  cdn_youtube BOOLEAN DEFAULT false,
  cdn_disney BOOLEAN DEFAULT false,
  cdn_globoplay BOOLEAN DEFAULT false,
  gaming_servers JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can read leads"
  ON public.leads FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can insert leads"
  ON public.leads FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

-- ----------------------------------------------------------------------------
-- user_messages (mensagens recebidas via formulário)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  subject text NOT NULL,
  message text NOT NULL,
  email text,
  phone text,
  lead_id uuid REFERENCES public.leads(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.user_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can read user_messages"
  ON public.user_messages FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

-- ----------------------------------------------------------------------------
-- whatsapp_conversations
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL,
  phone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  interest_score INTEGER DEFAULT 0,
  summary TEXT,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  human_handoff BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_conversations_phone ON public.whatsapp_conversations(phone);
CREATE INDEX IF NOT EXISTS idx_whatsapp_conversations_status ON public.whatsapp_conversations(status);
CREATE INDEX IF NOT EXISTS idx_whatsapp_conversations_lead ON public.whatsapp_conversations(lead_id);
ALTER TABLE public.whatsapp_conversations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can read conversations"
  ON public.whatsapp_conversations FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins can update conversations"
  ON public.whatsapp_conversations FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

-- ----------------------------------------------------------------------------
-- whatsapp_messages
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES public.whatsapp_conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_messages_conversation ON public.whatsapp_messages(conversation_id, created_at);
ALTER TABLE public.whatsapp_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can read messages"
  ON public.whatsapp_messages FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

-- ----------------------------------------------------------------------------
-- whatsapp_knowledge_base + match_knowledge
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_knowledge_base (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL DEFAULT 'manual',
  category TEXT,
  title TEXT,
  content TEXT NOT NULL,
  embedding vector(768),
  metadata JSONB,
  active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_kb_embedding ON public.whatsapp_knowledge_base
  USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
CREATE INDEX IF NOT EXISTS idx_whatsapp_kb_source ON public.whatsapp_knowledge_base(source);
CREATE INDEX IF NOT EXISTS idx_whatsapp_kb_active ON public.whatsapp_knowledge_base(active);
ALTER TABLE public.whatsapp_knowledge_base ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can read kb" ON public.whatsapp_knowledge_base FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins can insert kb" ON public.whatsapp_knowledge_base FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins can update kb" ON public.whatsapp_knowledge_base FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins can delete kb" ON public.whatsapp_knowledge_base FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

CREATE OR REPLACE FUNCTION public.match_knowledge(
  query_embedding vector(768),
  match_threshold float DEFAULT 0.7,
  match_count int DEFAULT 5
)
RETURNS TABLE (id uuid, source text, category text, title text, content text, similarity float)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
  SELECT kb.id, kb.source, kb.category, kb.title, kb.content,
         1 - (kb.embedding <=> query_embedding) AS similarity
  FROM public.whatsapp_knowledge_base kb
  WHERE kb.active = true AND kb.embedding IS NOT NULL
    AND 1 - (kb.embedding <=> query_embedding) > match_threshold
  ORDER BY kb.embedding <=> query_embedding
  LIMIT match_count;
END;
$$;

-- ----------------------------------------------------------------------------
-- whatsapp_ai_config
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_ai_config (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enabled BOOLEAN NOT NULL DEFAULT true,
  model TEXT NOT NULL DEFAULT 'google/gemini-2.5-flash',
  system_prompt TEXT NOT NULL,
  temperature NUMERIC NOT NULL DEFAULT 0.7,
  rag_top_k INTEGER NOT NULL DEFAULT 5,
  rag_threshold NUMERIC NOT NULL DEFAULT 0.7,
  handoff_keywords TEXT[] DEFAULT ARRAY['humano', 'atendente', 'pessoa', 'falar com alguém'],
  max_messages_per_conversation INTEGER NOT NULL DEFAULT 30,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.whatsapp_ai_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can read ai_config" ON public.whatsapp_ai_config FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins can update ai_config" ON public.whatsapp_ai_config FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins can insert ai_config" ON public.whatsapp_ai_config FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

INSERT INTO public.whatsapp_ai_config (system_prompt)
SELECT 'Você é a Elis, consultora comercial digital da K2 Network. Seja calorosa, próxima, objetiva. Use português brasileiro informal mas profissional. Mensagens curtas (máximo 4 linhas). Faça uma pergunta por vez. Quando perceber alta intenção de compra, ofereça agendar visita técnica gratuita. Se o lead pedir humano, sinalize handoff. NUNCA invente preços ou planos.'
WHERE NOT EXISTS (SELECT 1 FROM public.whatsapp_ai_config);

-- ----------------------------------------------------------------------------
-- churn_campaigns
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.churn_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ixc_contract_id TEXT NOT NULL,
  ixc_client_id TEXT NOT NULL,
  client_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  city TEXT,
  old_plan_name TEXT,
  old_plan_value NUMERIC,
  activation_date DATE,
  cancellation_date DATE NOT NULL,
  tenure_days INTEGER,
  cancellation_reason TEXT,
  cancellation_category TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  conversation_id UUID,
  detected_sentiment TEXT,
  detected_pain_points JSONB,
  offer_presented JSONB,
  selected_by UUID,
  sent_at TIMESTAMPTZ,
  responded_at TIMESTAMPTZ,
  converted_at TIMESTAMPTZ,
  handoff_briefing TEXT,
  handoff_sent_at TIMESTAMPTZ,
  suggested_plan TEXT,
  offer_used TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(ixc_contract_id)
);
CREATE INDEX IF NOT EXISTS idx_churn_status ON public.churn_campaigns(status);
CREATE INDEX IF NOT EXISTS idx_churn_phone ON public.churn_campaigns(phone);
CREATE INDEX IF NOT EXISTS idx_churn_cancel_date ON public.churn_campaigns(cancellation_date DESC);
CREATE INDEX IF NOT EXISTS idx_churn_conversation ON public.churn_campaigns(conversation_id);
ALTER TABLE public.churn_campaigns ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can read churn" ON public.churn_campaigns FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins can insert churn" ON public.churn_campaigns FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins can update churn" ON public.churn_campaigns FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins can delete churn" ON public.churn_campaigns FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

-- ----------------------------------------------------------------------------
-- whatsapp_settings (instância evolution + outros)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  default_outreach_template TEXT,
  outreach_enabled BOOLEAN NOT NULL DEFAULT true,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.whatsapp_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can read settings" ON public.whatsapp_settings FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins can manage settings" ON public.whatsapp_settings FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

-- ----------------------------------------------------------------------------
-- whatsapp_outreach (envio em massa / templates disparados)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.whatsapp_outreach (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL,
  phone TEXT NOT NULL,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  sent_at TIMESTAMPTZ,
  error TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_outreach_phone ON public.whatsapp_outreach(phone);
CREATE INDEX IF NOT EXISTS idx_outreach_status ON public.whatsapp_outreach(status);
ALTER TABLE public.whatsapp_outreach ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can read outreach" ON public.whatsapp_outreach FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins can manage outreach" ON public.whatsapp_outreach FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

-- ----------------------------------------------------------------------------
-- Trigger updated_at
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$;

DROP TRIGGER IF EXISTS trg_conv_touch ON public.whatsapp_conversations;
CREATE TRIGGER trg_conv_touch BEFORE UPDATE ON public.whatsapp_conversations
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
DROP TRIGGER IF EXISTS trg_kb_touch ON public.whatsapp_knowledge_base;
CREATE TRIGGER trg_kb_touch BEFORE UPDATE ON public.whatsapp_knowledge_base
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
DROP TRIGGER IF EXISTS trg_aiconf_touch ON public.whatsapp_ai_config;
CREATE TRIGGER trg_aiconf_touch BEFORE UPDATE ON public.whatsapp_ai_config
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
DROP TRIGGER IF EXISTS trg_churn_touch ON public.churn_campaigns;
CREATE TRIGGER trg_churn_touch BEFORE UPDATE ON public.churn_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
DROP TRIGGER IF EXISTS trg_settings_touch ON public.whatsapp_settings;
CREATE TRIGGER trg_settings_touch BEFORE UPDATE ON public.whatsapp_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();