ALTER TABLE public.nap_faixa_numeracao
  ADD COLUMN IF NOT EXISTS osm_tentado_em timestamptz;

CREATE INDEX IF NOT EXISTS idx_nap_faixa_osm_tentado_em
  ON public.nap_faixa_numeracao (osm_tentado_em)
  WHERE osm_id IS NULL;