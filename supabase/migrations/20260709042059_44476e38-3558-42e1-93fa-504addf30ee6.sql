ALTER TABLE public.whatsapp_conversations
  ADD COLUMN IF NOT EXISTS elis_nudge_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS elis_nudge_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS elis_closed_silent_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_wa_conv_elis_nudge_scan
  ON public.whatsapp_conversations (last_message_at)
  WHERE status = 'open' AND human_handoff = false AND elis_closed_silent_at IS NULL;