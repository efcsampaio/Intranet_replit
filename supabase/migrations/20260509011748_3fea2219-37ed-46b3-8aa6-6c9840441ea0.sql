CREATE TABLE public.installation_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  os_id text NOT NULL UNIQUE,
  client_id text NOT NULL,
  client_name text NOT NULL,
  phone text NOT NULL,
  city text,
  scheduled_at timestamptz NOT NULL,
  tecnico_name text,
  tecnico_id text,
  status_contato text NOT NULL DEFAULT 'nao_contatado',
  whatsapp_sent_at timestamptz,
  whatsapp_message text,
  confirmed_at timestamptz,
  reschedule_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_installation_contacts_scheduled_at ON public.installation_contacts(scheduled_at);
CREATE INDEX idx_installation_contacts_status ON public.installation_contacts(status_contato);

ALTER TABLE public.installation_contacts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can read installation_contacts"
  ON public.installation_contacts FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can update installation_contacts"
  ON public.installation_contacts FOR UPDATE TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins can insert installation_contacts"
  ON public.installation_contacts FOR INSERT TO authenticated
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE TRIGGER trg_installation_contacts_updated_at
  BEFORE UPDATE ON public.installation_contacts
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();