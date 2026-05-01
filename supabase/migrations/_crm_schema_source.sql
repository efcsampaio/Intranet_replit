--
============================================================================

-- CRM K2 Connect --- Schema completo (rodar 1x no novo Supabase da K2
Connect)

--
============================================================================

-- Pré-requisito: o projeto já deve ter:

-- - Tabela public.user_roles + enum app_role + função has_role(uuid,
app_role)

-- - (Já existe no K2 Connect --- confirmar antes)

--
============================================================================

-- 1) Extensão pgvector para RAG

CREATE EXTENSION IF NOT EXISTS vector;

--
============================================================================

-- 2) leads (necessária --- AdminWhatsApp e churn referenciam)

--
============================================================================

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

CREATE POLICY \"Admins can read leads\" ON public.leads FOR SELECT TO
authenticated USING (has_role(auth.uid(), \'admin\'));

--
============================================================================

-- 3) WhatsApp --- conversations / messages / outreach / settings /
ai_config / kb

--
============================================================================

CREATE TABLE IF NOT EXISTS public.whatsapp_conversations (

id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

lead_id UUID,

phone TEXT NOT NULL,

status TEXT NOT NULL DEFAULT \'open\',

interest_score INTEGER DEFAULT 0,

summary TEXT,

last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),

human_handoff BOOLEAN NOT NULL DEFAULT false,

created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

updated_at TIMESTAMPTZ NOT NULL DEFAULT now()

);

CREATE INDEX IF NOT EXISTS idx_whatsapp_conv_phone ON
public.whatsapp_conversations(phone);

ALTER TABLE public.whatsapp_conversations ENABLE ROW LEVEL SECURITY;

CREATE POLICY \"Admins can read conversations\" ON
public.whatsapp_conversations FOR SELECT TO authenticated USING
(has_role(auth.uid(), \'admin\'));

CREATE POLICY \"Admins can update conversations\" ON
public.whatsapp_conversations FOR UPDATE TO authenticated USING
(has_role(auth.uid(), \'admin\')) WITH CHECK (has_role(auth.uid(),
\'admin\'));

CREATE TABLE IF NOT EXISTS public.whatsapp_messages (

id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

conversation_id UUID NOT NULL REFERENCES
public.whatsapp_conversations(id) ON DELETE CASCADE,

role TEXT NOT NULL,

content TEXT NOT NULL,

metadata JSONB,

created_at TIMESTAMPTZ NOT NULL DEFAULT now()

);

CREATE INDEX IF NOT EXISTS idx_whatsapp_msg_conv ON
public.whatsapp_messages(conversation_id, created_at);

ALTER TABLE public.whatsapp_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY \"Admins can read messages\" ON public.whatsapp_messages
FOR SELECT TO authenticated USING (has_role(auth.uid(), \'admin\'));

CREATE TABLE IF NOT EXISTS public.whatsapp_outreach (

id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

lead_id UUID,

phone TEXT NOT NULL,

message TEXT NOT NULL,

status TEXT NOT NULL DEFAULT \'pending\',

error TEXT,

mode TEXT NOT NULL DEFAULT \'auto\',

evolution_response JSONB,

created_at TIMESTAMPTZ NOT NULL DEFAULT now()

);

ALTER TABLE public.whatsapp_outreach ENABLE ROW LEVEL SECURITY;

CREATE POLICY \"Admins can read outreach\" ON public.whatsapp_outreach
FOR SELECT TO authenticated USING (has_role(auth.uid(), \'admin\'));

CREATE TABLE IF NOT EXISTS public.whatsapp_settings (

id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

message_template TEXT NOT NULL DEFAULT \'Olá {nome}! 👋

Vimos que sua conexão da {provedor} obteve apenas {download} Mbps de
download (score {score}/100), abaixo do seu plano contratado.

Conheça nossas opções de internet de alta performance --- fale com a
gente! 🚀\',

score_threshold INTEGER NOT NULL DEFAULT 70,

cooldown_days INTEGER NOT NULL DEFAULT 7,

auto_send_enabled BOOLEAN NOT NULL DEFAULT true,

updated_at TIMESTAMPTZ NOT NULL DEFAULT now()

);

ALTER TABLE public.whatsapp_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY \"Admins can read settings\" ON public.whatsapp_settings
FOR SELECT TO authenticated USING (has_role(auth.uid(), \'admin\'));

CREATE POLICY \"Admins can update settings\" ON public.whatsapp_settings
FOR UPDATE TO authenticated USING (has_role(auth.uid(), \'admin\')) WITH
CHECK (has_role(auth.uid(), \'admin\'));

INSERT INTO public.whatsapp_settings (message_template, score_threshold,
cooldown_days, auto_send_enabled)

VALUES (DEFAULT, 70, 7, true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.whatsapp_ai_config (

id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

enabled BOOLEAN NOT NULL DEFAULT true,

model TEXT NOT NULL DEFAULT \'google/gemini-2.5-flash\',

temperature NUMERIC NOT NULL DEFAULT 0.7,

rag_top_k INTEGER NOT NULL DEFAULT 5,

rag_threshold NUMERIC NOT NULL DEFAULT 0.7,

max_messages_per_conversation INTEGER NOT NULL DEFAULT 30,

handoff_keywords TEXT[] DEFAULT
ARRAY[\'humano\',\'atendente\',\'pessoa\',\'falar com alguém\'],

system_prompt TEXT NOT NULL DEFAULT \'Você é um assistente comercial.
Configure o prompt no painel admin.\',

updated_at TIMESTAMPTZ NOT NULL DEFAULT now()

);

ALTER TABLE public.whatsapp_ai_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY \"Admins can read ai_config\" ON public.whatsapp_ai_config
FOR SELECT TO authenticated USING (has_role(auth.uid(), \'admin\'));

CREATE POLICY \"Admins can update ai_config\" ON
public.whatsapp_ai_config FOR UPDATE TO authenticated USING
(has_role(auth.uid(), \'admin\')) WITH CHECK (has_role(auth.uid(),
\'admin\'));

INSERT INTO public.whatsapp_ai_config DEFAULT VALUES ON CONFLICT DO
NOTHING;

CREATE TABLE IF NOT EXISTS public.whatsapp_knowledge_base (

id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

source TEXT NOT NULL DEFAULT \'manual\',

category TEXT,

title TEXT,

content TEXT NOT NULL,

embedding vector(768),

metadata JSONB,

active BOOLEAN NOT NULL DEFAULT true,

created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

updated_at TIMESTAMPTZ NOT NULL DEFAULT now()

);

ALTER TABLE public.whatsapp_knowledge_base ENABLE ROW LEVEL SECURITY;

CREATE POLICY \"Admins can read kb\" ON public.whatsapp_knowledge_base
FOR SELECT TO authenticated USING (has_role(auth.uid(), \'admin\'));

CREATE POLICY \"Admins can insert kb\" ON public.whatsapp_knowledge_base
FOR INSERT TO authenticated WITH CHECK (has_role(auth.uid(),
\'admin\'));

CREATE POLICY \"Admins can update kb\" ON public.whatsapp_knowledge_base
FOR UPDATE TO authenticated USING (has_role(auth.uid(), \'admin\')) WITH
CHECK (has_role(auth.uid(), \'admin\'));

CREATE POLICY \"Admins can delete kb\" ON public.whatsapp_knowledge_base
FOR DELETE TO authenticated USING (has_role(auth.uid(), \'admin\'));

--
============================================================================

-- 4) Churn / IXC log / user messages

--
============================================================================

CREATE TABLE IF NOT EXISTS public.churn_campaigns (

id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

ixc_contract_id TEXT NOT NULL UNIQUE,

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

status TEXT NOT NULL DEFAULT \'pending\',

conversation_id UUID,

detected_sentiment TEXT,

detected_pain_points JSONB,

offer_presented JSONB,

selected_by UUID,

sent_at TIMESTAMPTZ,

responded_at TIMESTAMPTZ,

converted_at TIMESTAMPTZ,

suggested_plan TEXT,

offer_used TEXT,

handoff_briefing TEXT,

handoff_sent_at TIMESTAMPTZ,

created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

updated_at TIMESTAMPTZ NOT NULL DEFAULT now()

);

ALTER TABLE public.churn_campaigns ENABLE ROW LEVEL SECURITY;

CREATE POLICY \"Admins can read churn campaigns\" ON
public.churn_campaigns FOR SELECT TO authenticated USING
(has_role(auth.uid(), \'admin\'));

CREATE POLICY \"Admins can insert churn campaigns\" ON
public.churn_campaigns FOR INSERT TO authenticated WITH CHECK
(has_role(auth.uid(), \'admin\'));

CREATE POLICY \"Admins can update churn campaigns\" ON
public.churn_campaigns FOR UPDATE TO authenticated USING
(has_role(auth.uid(), \'admin\')) WITH CHECK (has_role(auth.uid(),
\'admin\'));

CREATE POLICY \"Admins can delete churn campaigns\" ON
public.churn_campaigns FOR DELETE TO authenticated USING
(has_role(auth.uid(), \'admin\'));

CREATE TABLE IF NOT EXISTS public.ixc_query_log (

id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

action TEXT NOT NULL,

ok BOOLEAN NOT NULL DEFAULT true,

details JSONB,

created_at TIMESTAMPTZ NOT NULL DEFAULT now()

);

ALTER TABLE public.ixc_query_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY \"Admins can read ixc logs\" ON public.ixc_query_log FOR
SELECT TO authenticated USING (has_role(auth.uid(), \'admin\'));

CREATE TABLE IF NOT EXISTS public.user_messages (

id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

name TEXT NOT NULL,

subject TEXT NOT NULL,

message TEXT NOT NULL,

email TEXT,

phone TEXT,

lead_id UUID,

created_at TIMESTAMPTZ NOT NULL DEFAULT now()

);

ALTER TABLE public.user_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY \"Admins can read messages\" ON public.user_messages FOR
SELECT TO authenticated USING (has_role(auth.uid(), \'admin\'));

CREATE POLICY \"Anyone can insert messages\" ON public.user_messages FOR
INSERT TO public WITH CHECK (true);

--
============================================================================

-- 5) Funções auxiliares

--
============================================================================

CREATE OR REPLACE FUNCTION public.can_send_whatsapp(_phone text, _days
integer DEFAULT 7)

RETURNS boolean

LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public

AS \$\$

SELECT NOT EXISTS (

SELECT 1 FROM public.whatsapp_outreach

WHERE phone = _phone AND status = \'success\'

AND created_at > now() - (_days \|\| \' days\')::interval

);

\$\$;

CREATE OR REPLACE FUNCTION public.match_knowledge(query_embedding
vector, match_threshold double precision DEFAULT 0.7, match_count
integer DEFAULT 5)

RETURNS TABLE(id uuid, source text, category text, title text, content
text, similarity double precision)

LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public

AS \$\$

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

\$\$;

--
============================================================================

-- FIM. Próximo passo: rodar 02_data.sql para importar dados
existentes.

--
============================================================================
