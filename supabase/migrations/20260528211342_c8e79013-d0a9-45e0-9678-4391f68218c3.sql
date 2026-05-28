CREATE TABLE public.crm_blacklist (
  id uuid NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  phone text,
  ixc_client_id text,
  ixc_contract_id text,
  client_name text,
  reason text NOT NULL,
  reason_category text NOT NULL DEFAULT 'outro',
  active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_blacklist TO authenticated;
GRANT ALL ON public.crm_blacklist TO service_role;

ALTER TABLE public.crm_blacklist ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage crm_blacklist"
ON public.crm_blacklist
FOR ALL
TO authenticated
USING (has_role(auth.uid(), 'admin'::app_role))
WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE INDEX idx_crm_blacklist_phone ON public.crm_blacklist (phone) WHERE active;
CREATE INDEX idx_crm_blacklist_client ON public.crm_blacklist (ixc_client_id) WHERE active;

CREATE TRIGGER update_crm_blacklist_updated_at
BEFORE UPDATE ON public.crm_blacklist
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();