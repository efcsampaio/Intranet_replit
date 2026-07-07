
CREATE TABLE public.datastone_person_enriched (
  cpf TEXT PRIMARY KEY,
  name TEXT,
  street TEXT,
  number TEXT,
  postal_code TEXT,
  whatsapp_ddd TEXT,
  whatsapp_number TEXT,
  enriched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '30 days')
);

CREATE INDEX idx_datastone_person_enriched_expires ON public.datastone_person_enriched (expires_at);

GRANT ALL ON public.datastone_person_enriched TO service_role;

ALTER TABLE public.datastone_person_enriched ENABLE ROW LEVEL SECURITY;

CREATE POLICY "service role only" ON public.datastone_person_enriched
  FOR ALL TO service_role USING (true) WITH CHECK (true);
