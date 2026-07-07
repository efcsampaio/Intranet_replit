
CREATE TABLE public.datastone_person_cache (
  cpf TEXT PRIMARY KEY,
  street TEXT,
  number TEXT,
  neighborhood TEXT,
  postal_code TEXT,
  priority INTEGER,
  cached_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '30 days')
);

GRANT ALL ON public.datastone_person_cache TO service_role;

ALTER TABLE public.datastone_person_cache ENABLE ROW LEVEL SECURITY;

CREATE POLICY "service role only"
  ON public.datastone_person_cache
  FOR ALL
  USING (false)
  WITH CHECK (false);

CREATE INDEX idx_datastone_person_cache_expires ON public.datastone_person_cache(expires_at);
CREATE INDEX idx_datastone_person_cache_postal ON public.datastone_person_cache(postal_code);
