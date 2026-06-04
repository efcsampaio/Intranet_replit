-- Add retencao_final to outreach_type enum if missing
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'outreach_type' AND e.enumlabel = 'retencao_final'
  ) THEN
    ALTER TYPE outreach_type ADD VALUE 'retencao_final';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.retencao_final_alvo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_name text NOT NULL,
  ixc_client_id text,
  ixc_contract_id text,
  phone text,
  city text,
  plano text,
  plano_valor numeric,
  data_ativacao date,
  tenure_days integer,
  valor_em_aberto numeric,
  motivo_categoria text NOT NULL DEFAULT 'outros',
  motivo_raw text,
  status text NOT NULL DEFAULT 'pending_enrichment',
  conversation_id uuid,
  scheduled_send_at timestamptz,
  sent_at timestamptz,
  responded_at timestamptz,
  last_message_at timestamptz,
  total_tentativas integer NOT NULL DEFAULT 0,
  outcome text,
  outcome_note text,
  import_batch_id uuid,
  imported_by uuid,
  enrichment_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT retencao_final_motivo_chk CHECK (motivo_categoria IN ('inadimplencia','mudanca_endereco','insatisfacao','outros')),
  CONSTRAINT retencao_final_status_chk CHECK (status IN ('pending_enrichment','ready','sent','responded','recuperado','perdido','cancelled','failed','blacklist'))
);

CREATE INDEX IF NOT EXISTS idx_retencao_final_status ON public.retencao_final_alvo(status);
CREATE INDEX IF NOT EXISTS idx_retencao_final_motivo ON public.retencao_final_alvo(motivo_categoria);
CREATE INDEX IF NOT EXISTS idx_retencao_final_conv ON public.retencao_final_alvo(conversation_id);
CREATE INDEX IF NOT EXISTS idx_retencao_final_phone ON public.retencao_final_alvo(phone);
CREATE INDEX IF NOT EXISTS idx_retencao_final_batch ON public.retencao_final_alvo(import_batch_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.retencao_final_alvo TO authenticated;
GRANT ALL ON public.retencao_final_alvo TO service_role;

ALTER TABLE public.retencao_final_alvo ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admin manage retencao_final_alvo"
  ON public.retencao_final_alvo
  FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Cobranca/supervisor/admin read retencao_final_alvo"
  ON public.retencao_final_alvo
  FOR SELECT TO authenticated
  USING (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'cobranca'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
  );

CREATE TRIGGER trg_retencao_final_alvo_updated_at
  BEFORE UPDATE ON public.retencao_final_alvo
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();