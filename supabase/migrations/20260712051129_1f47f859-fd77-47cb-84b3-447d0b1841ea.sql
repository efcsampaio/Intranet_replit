
CREATE TABLE public.k2cob_inadimplencia_titulos_cache (
  ano int NOT NULL,
  mes int NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  payload jsonb NOT NULL,
  PRIMARY KEY (ano, mes)
);
GRANT SELECT ON public.k2cob_inadimplencia_titulos_cache TO anon, authenticated;
GRANT ALL ON public.k2cob_inadimplencia_titulos_cache TO service_role;
ALTER TABLE public.k2cob_inadimplencia_titulos_cache ENABLE ROW LEVEL SECURITY;
CREATE POLICY "cache leitura publica" ON public.k2cob_inadimplencia_titulos_cache
  FOR SELECT USING (true);
