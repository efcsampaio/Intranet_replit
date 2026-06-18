
ALTER TABLE public.whatsapp_conversations
  ADD COLUMN IF NOT EXISTS outcome text,
  ADD COLUMN IF NOT EXISTS closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS closed_by uuid,
  ADD COLUMN IF NOT EXISTS closing_note text;

CREATE INDEX IF NOT EXISTS idx_wa_conv_queue_outcome_closed
  ON public.whatsapp_conversations (queue_key, outcome, closed_at DESC)
  WHERE outcome IS NOT NULL;
