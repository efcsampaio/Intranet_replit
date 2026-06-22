
-- 1) Novo valor no enum de status
ALTER TYPE renovacao_status_negociacao ADD VALUE IF NOT EXISTS 'aguardando_novo_contato';

-- 2) Coluna de reagendamento
ALTER TABLE public.contratos_renovacao
  ADD COLUMN IF NOT EXISTS proxima_tentativa_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_renovacao_proxima_tentativa
  ON public.contratos_renovacao(proxima_tentativa_at)
  WHERE proxima_tentativa_at IS NOT NULL;

-- 3) Enum de categoria de falha (separa para enriquecimento)
DO $$ BEGIN
  CREATE TYPE renovacao_outreach_status AS ENUM ('sent','delivered','read','replied','failed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE renovacao_outreach_failure_category AS ENUM (
    'phone_missing','phone_invalid','blocked','optout','meta_error','other'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE renovacao_outreach_button AS ENUM ('presente','atendente','agora_nao');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 4) Tabela de log de disparos
CREATE TABLE IF NOT EXISTS public.renovacao_outreach (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  renovacao_id uuid REFERENCES public.contratos_renovacao(id) ON DELETE SET NULL,
  ixc_contrato_id text,
  ixc_cliente_id text,
  phone text,
  persona text NOT NULL DEFAULT 'Cecilia',
  template_name text,
  status renovacao_outreach_status NOT NULL DEFAULT 'sent',
  failure_reason text,
  failure_category renovacao_outreach_failure_category,
  button_clicked renovacao_outreach_button,
  meta_message_id text,
  attempt smallint NOT NULL DEFAULT 1,
  sent_at timestamptz NOT NULL DEFAULT now(),
  replied_at timestamptz,
  triggered_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_renovacao_outreach_phone ON public.renovacao_outreach(phone);
CREATE INDEX IF NOT EXISTS idx_renovacao_outreach_status ON public.renovacao_outreach(status);
CREATE INDEX IF NOT EXISTS idx_renovacao_outreach_sent_at ON public.renovacao_outreach(sent_at DESC);
CREATE INDEX IF NOT EXISTS idx_renovacao_outreach_renovacao ON public.renovacao_outreach(renovacao_id);
CREATE INDEX IF NOT EXISTS idx_renovacao_outreach_phone_recent ON public.renovacao_outreach(phone, sent_at DESC) WHERE status IN ('sent','delivered','read');

GRANT SELECT ON public.renovacao_outreach TO authenticated;
GRANT ALL ON public.renovacao_outreach TO service_role;

ALTER TABLE public.renovacao_outreach ENABLE ROW LEVEL SECURITY;

CREATE POLICY "renovacao_outreach_select_authorized"
  ON public.renovacao_outreach FOR SELECT
  TO authenticated
  USING (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'cobranca'::app_role)
    OR has_role(auth.uid(), 'comercial'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
  );

CREATE TRIGGER trg_renovacao_outreach_updated_at
  BEFORE UPDATE ON public.renovacao_outreach
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 5) Persona Cecilia para K2Talks
INSERT INTO public.k2talks_personas (name, description, tone, instructions, model, temperature, active)
SELECT 'Cecilia',
  'Persona da campanha de renovação de contratos. Acolhedora, focada em renegociação e benefícios.',
  'acolhedora, próxima, otimista',
  'Você é Cecilia, da K2 Network. Conduz a campanha de renovação de contratos. Tom caloroso, foco em apresentar o benefício do upgrade de +100 Mega e fechar a renovação. Use o primeiro nome do cliente, agradeça pela parceria, evite jargões.',
  'google/gemini-2.5-flash', 0.7, true
WHERE NOT EXISTS (SELECT 1 FROM public.k2talks_personas WHERE name = 'Cecilia');

UPDATE public.k2talks_queues
   SET persona_name = 'Cecilia',
       persona_id = (SELECT id FROM public.k2talks_personas WHERE name = 'Cecilia' LIMIT 1)
 WHERE key = 'renovacao';
