
CREATE TABLE IF NOT EXISTS public.k2cob_os_classificacao_cache (
  os_id text PRIMARY KEY,
  tipo text NOT NULL,
  classificacao text NOT NULL,
  desc_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.k2cob_os_classificacao_cache TO authenticated;
GRANT ALL ON public.k2cob_os_classificacao_cache TO service_role;

ALTER TABLE public.k2cob_os_classificacao_cache ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins/supervisors can view classification cache"
ON public.k2cob_os_classificacao_cache
FOR SELECT TO authenticated
USING (
  public.has_role(auth.uid(), 'admin'::app_role)
  OR public.has_role(auth.uid(), 'supervisor'::app_role)
);

CREATE INDEX IF NOT EXISTS idx_k2cob_os_cache_tipo ON public.k2cob_os_classificacao_cache(tipo);
