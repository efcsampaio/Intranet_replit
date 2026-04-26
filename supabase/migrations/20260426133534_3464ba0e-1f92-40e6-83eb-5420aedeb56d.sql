CREATE TABLE IF NOT EXISTS public.comercial_instaladas_cache (
  cache_key TEXT PRIMARY KEY,
  mes_referencia TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_hash TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  refreshed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

ALTER TABLE public.comercial_instaladas_cache ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view comercial instaladas cache" ON public.comercial_instaladas_cache;
CREATE POLICY "Authenticated users can view comercial instaladas cache"
ON public.comercial_instaladas_cache
FOR SELECT
TO authenticated
USING (true);

CREATE INDEX IF NOT EXISTS idx_comercial_instaladas_cache_mes
ON public.comercial_instaladas_cache (mes_referencia);

CREATE INDEX IF NOT EXISTS idx_comercial_instaladas_cache_expires
ON public.comercial_instaladas_cache (expires_at);

DROP TRIGGER IF EXISTS update_comercial_instaladas_cache_updated_at ON public.comercial_instaladas_cache;
CREATE TRIGGER update_comercial_instaladas_cache_updated_at
BEFORE UPDATE ON public.comercial_instaladas_cache
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();