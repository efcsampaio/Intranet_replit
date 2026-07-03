
-- =====================================================================
-- Lembrete D-1: cria tabelas de alvo/outreach e adiciona prioridade em K2Cob.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.lembrete_vencimento_alvo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ixc_client_id text,
  ixc_contract_id text NOT NULL,
  ixc_titulo_id text,
  phone text,
  client_name text,
  valor numeric(12,2),
  data_vencimento date NOT NULL,
  data_disparo date,
  dispatch_status text NOT NULL DEFAULT 'pending',
  dispatch_reason text,
  wa_message_id text,
  conversation_id uuid,
  dispatched_at timestamptz,
  pix_emv text,
  pix_cached_at timestamptz,
  encerrado_bot boolean NOT NULL DEFAULT false,
  motivo_encerramento text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ixc_contract_id, data_vencimento)
);
CREATE INDEX IF NOT EXISTS idx_lembrete_alvo_dispatch ON public.lembrete_vencimento_alvo (data_disparo, dispatch_status);
CREATE INDEX IF NOT EXISTS idx_lembrete_alvo_phone ON public.lembrete_vencimento_alvo (phone);

GRANT SELECT ON public.lembrete_vencimento_alvo TO authenticated;
GRANT ALL ON public.lembrete_vencimento_alvo TO service_role;
ALTER TABLE public.lembrete_vencimento_alvo ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "read_lembrete_alvo" ON public.lembrete_vencimento_alvo;
CREATE POLICY "read_lembrete_alvo" ON public.lembrete_vencimento_alvo
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'cobranca'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
    OR public.is_k2talks_queue_member('lembrete_d1')
  );

CREATE TRIGGER trg_lembrete_alvo_updated
  BEFORE UPDATE ON public.lembrete_vencimento_alvo
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Log de disparos
CREATE TABLE IF NOT EXISTS public.lembrete_vencimento_outreach (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alvo_id uuid REFERENCES public.lembrete_vencimento_alvo(id) ON DELETE SET NULL,
  ixc_contract_id text,
  ixc_client_id text,
  phone text,
  template_name text,
  wa_message_id text,
  wa_status text,
  wa_error text,
  conversation_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_lembrete_outreach_alvo ON public.lembrete_vencimento_outreach (alvo_id);

GRANT SELECT ON public.lembrete_vencimento_outreach TO authenticated;
GRANT ALL ON public.lembrete_vencimento_outreach TO service_role;
ALTER TABLE public.lembrete_vencimento_outreach ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "read_lembrete_outreach" ON public.lembrete_vencimento_outreach;
CREATE POLICY "read_lembrete_outreach" ON public.lembrete_vencimento_outreach
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'cobranca'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
  );

-- Prioridade em conversas K2Cob (badge vermelha na fila)
ALTER TABLE public.k2cob_conversations
  ADD COLUMN IF NOT EXISTS prioridade text NOT NULL DEFAULT 'normal';
