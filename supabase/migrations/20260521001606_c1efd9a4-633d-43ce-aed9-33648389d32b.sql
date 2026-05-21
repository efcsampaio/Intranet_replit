ALTER TABLE public.installation_contacts
  ADD COLUMN IF NOT EXISTS nap_alert_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS nap_alert_prefixo TEXT;