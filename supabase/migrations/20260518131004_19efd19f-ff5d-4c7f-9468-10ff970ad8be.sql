ALTER TABLE public.clientes_geolocalizacao
  ADD COLUMN IF NOT EXISTS geocodificacao_status text NOT NULL DEFAULT 'pendente',
  ADD COLUMN IF NOT EXISTS geocodificacao_erro text,
  ADD COLUMN IF NOT EXISTS geocodificacao_tentativas integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_clientes_geo_status
  ON public.clientes_geolocalizacao (geocodificacao_status);

UPDATE public.clientes_geolocalizacao
  SET geocodificacao_status = 'ok'
  WHERE latitude IS NOT NULL AND longitude IS NOT NULL AND geocodificacao_status = 'pendente';