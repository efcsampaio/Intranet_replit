ALTER TABLE public.installation_contacts
  ADD COLUMN IF NOT EXISTS rescheduled_at timestamp with time zone,
  ADD COLUMN IF NOT EXISTS original_scheduled_at timestamp with time zone;