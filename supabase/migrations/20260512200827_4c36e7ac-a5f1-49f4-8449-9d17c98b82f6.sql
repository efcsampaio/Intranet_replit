ALTER TABLE public.installation_contacts
ADD COLUMN IF NOT EXISTS last_handoff_notified_at TIMESTAMPTZ;