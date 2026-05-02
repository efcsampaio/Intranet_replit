
-- Tabela para registrar contatos recebidos fora do horário comercial
-- que precisam ser retornados no próximo dia útil.
CREATE TABLE IF NOT EXISTS public.whatsapp_pending_followups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL,
  phone text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  scheduled_for timestamptz NOT NULL,
  processed_at timestamptz,
  status text NOT NULL DEFAULT 'pending', -- pending | sent | failed | skipped
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pending_followups_status_scheduled
  ON public.whatsapp_pending_followups (status, scheduled_for);

CREATE INDEX IF NOT EXISTS idx_pending_followups_conversation
  ON public.whatsapp_pending_followups (conversation_id);

ALTER TABLE public.whatsapp_pending_followups ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can read pending followups"
  ON public.whatsapp_pending_followups
  FOR SELECT
  TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role));
