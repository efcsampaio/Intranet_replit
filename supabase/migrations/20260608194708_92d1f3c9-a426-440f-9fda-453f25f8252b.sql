ALTER TABLE public.crm_master_contact
  ADD COLUMN IF NOT EXISTS notify_k2cob_client_response boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS notify_k2cob_ai_help boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS notify_k2cob_pix_paid boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS notify_k2cob_daily_summary boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS notify_financeiro_daily_sales boolean NOT NULL DEFAULT false;