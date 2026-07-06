
CREATE TABLE IF NOT EXISTS public.atlas_nap_eligibility (
  prefixo_nap TEXT PRIMARY KEY,
  eligible BOOLEAN NOT NULL DEFAULT false,
  reason TEXT NOT NULL DEFAULT 'nao_verificado',
  has_geo BOOLEAN NOT NULL DEFAULT false,
  has_addresses BOOLEAN NOT NULL DEFAULT false,
  has_datastone BOOLEAN NOT NULL DEFAULT false,
  has_leads BOOLEAN NOT NULL DEFAULT false,
  opportunities_count INTEGER NOT NULL DEFAULT 0,
  addresses_count INTEGER NOT NULL DEFAULT 0,
  active_clients_count INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.atlas_nap_eligibility TO authenticated;
GRANT ALL ON public.atlas_nap_eligibility TO service_role;

ALTER TABLE public.atlas_nap_eligibility ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Atlas users can read eligibility"
  ON public.atlas_nap_eligibility FOR SELECT
  TO authenticated USING (true);

CREATE POLICY "Atlas users can upsert eligibility"
  ON public.atlas_nap_eligibility FOR INSERT
  TO authenticated WITH CHECK (true);

CREATE POLICY "Atlas users can update eligibility"
  ON public.atlas_nap_eligibility FOR UPDATE
  TO authenticated USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_atlas_nap_eligibility_eligible
  ON public.atlas_nap_eligibility (eligible, checked_at DESC);

CREATE OR REPLACE FUNCTION public.tg_atlas_nap_eligibility_updated()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS trg_atlas_nap_eligibility_updated ON public.atlas_nap_eligibility;
CREATE TRIGGER trg_atlas_nap_eligibility_updated
  BEFORE UPDATE ON public.atlas_nap_eligibility
  FOR EACH ROW EXECUTE FUNCTION public.tg_atlas_nap_eligibility_updated();
