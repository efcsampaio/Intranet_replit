ALTER TABLE public.churn_campaigns
  ADD COLUMN IF NOT EXISTS scheduled_callback_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS scheduled_callback_note text;

CREATE INDEX IF NOT EXISTS idx_churn_campaigns_scheduled_callback_at
  ON public.churn_campaigns (scheduled_callback_at)
  WHERE scheduled_callback_at IS NOT NULL;