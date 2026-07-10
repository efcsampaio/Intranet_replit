CREATE TABLE public.ixc_enriquecer (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  phone TEXT NOT NULL,
  ixc_client_id TEXT,
  ixc_contract_id TEXT,
  client_name TEXT,
  source_queue TEXT,
  first_error_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  error_count INT NOT NULL DEFAULT 1,
  last_error_reason TEXT,
  enriched_at TIMESTAMPTZ,
  enriched_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  enriched_note TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Dedup: 1 registro por (phone, ixc_client_id). NULLS NOT DISTINCT (PG 15+)
-- trata dois NULLs como iguais para efeito de unicidade.
CREATE UNIQUE INDEX ixc_enriquecer_phone_client_uidx
  ON public.ixc_enriquecer (phone, ixc_client_id) NULLS NOT DISTINCT;

CREATE INDEX ixc_enriquecer_phone_idx ON public.ixc_enriquecer (phone);
CREATE INDEX ixc_enriquecer_active_idx ON public.ixc_enriquecer (enriched_at) WHERE enriched_at IS NULL;
CREATE INDEX ixc_enriquecer_source_idx ON public.ixc_enriquecer (source_queue);
CREATE INDEX ixc_enriquecer_last_error_idx ON public.ixc_enriquecer (last_error_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.ixc_enriquecer TO authenticated;
GRANT ALL ON public.ixc_enriquecer TO service_role;

ALTER TABLE public.ixc_enriquecer ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage ixc_enriquecer"
  ON public.ixc_enriquecer FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

CREATE TRIGGER trg_ixc_enriquecer_updated_at
  BEFORE UPDATE ON public.ixc_enriquecer
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.campaign_aborted_dispatches (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  phone TEXT NOT NULL,
  ixc_client_id TEXT,
  ixc_contract_id TEXT,
  client_name TEXT,
  queue_key TEXT,
  function_name TEXT,
  ixc_enriquecer_id UUID REFERENCES public.ixc_enriquecer(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  aborted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX campaign_aborted_dispatches_at_idx
  ON public.campaign_aborted_dispatches (aborted_at DESC);
CREATE INDEX campaign_aborted_dispatches_queue_idx
  ON public.campaign_aborted_dispatches (queue_key, aborted_at DESC);
CREATE INDEX campaign_aborted_dispatches_phone_idx
  ON public.campaign_aborted_dispatches (phone);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.campaign_aborted_dispatches TO authenticated;
GRANT ALL ON public.campaign_aborted_dispatches TO service_role;

ALTER TABLE public.campaign_aborted_dispatches ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins view aborted dispatches"
  ON public.campaign_aborted_dispatches FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins insert aborted dispatches"
  ON public.campaign_aborted_dispatches FOR INSERT
  TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));