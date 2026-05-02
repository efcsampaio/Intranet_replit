-- Master contact for AI notifications during testing
CREATE TABLE public.crm_master_contact (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text NOT NULL,
  name text,
  notify_on_client_response boolean NOT NULL DEFAULT true,
  notify_on_outreach_summary boolean NOT NULL DEFAULT true,
  notify_on_ai_help_request boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.crm_master_contact ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage master contact"
ON public.crm_master_contact
FOR ALL
TO authenticated
USING (public.is_admin(auth.uid()))
WITH CHECK (public.is_admin(auth.uid()));

CREATE TRIGGER trg_crm_master_contact_updated
BEFORE UPDATE ON public.crm_master_contact
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Log of notifications sent to master (avoids dupes / debug)
CREATE TABLE public.crm_master_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL, -- client_response | outreach_summary | ai_help
  conversation_id uuid,
  phone text,
  client_name text,
  payload jsonb,
  sent_ok boolean,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.crm_master_notifications ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read master notifications"
ON public.crm_master_notifications
FOR SELECT
TO authenticated
USING (public.is_admin(auth.uid()));

CREATE INDEX idx_crm_master_notif_created ON public.crm_master_notifications (created_at DESC);