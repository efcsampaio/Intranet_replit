ALTER TABLE public.crm_outbound_log
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'sent',
  ADD COLUMN IF NOT EXISTS reason text;

CREATE INDEX IF NOT EXISTS idx_crm_outbound_log_status_time
  ON public.crm_outbound_log (status, sent_at DESC);

CREATE INDEX IF NOT EXISTS idx_crm_outbound_log_queue_time
  ON public.crm_outbound_log (queue_key, sent_at DESC);