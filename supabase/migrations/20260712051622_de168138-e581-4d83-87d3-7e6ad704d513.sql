
CREATE TABLE public.k2cob_ixc_mes_cache (
  ano int NOT NULL,
  mes int NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  payload jsonb NOT NULL,
  PRIMARY KEY (ano, mes)
);
GRANT SELECT ON public.k2cob_ixc_mes_cache TO anon, authenticated;
GRANT ALL ON public.k2cob_ixc_mes_cache TO service_role;
ALTER TABLE public.k2cob_ixc_mes_cache ENABLE ROW LEVEL SECURITY;
CREATE POLICY "leitura publica mes cache" ON public.k2cob_ixc_mes_cache
  FOR SELECT USING (true);
