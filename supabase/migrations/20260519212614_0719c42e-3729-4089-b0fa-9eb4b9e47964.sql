CREATE TABLE IF NOT EXISTS public.rua_osm (
  osm_id     BIGINT PRIMARY KEY,
  nome       TEXT NOT NULL,
  nome_norm  TEXT NOT NULL,
  bairro     TEXT,
  coords     jsonb NOT NULL,
  criado_em  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rua_osm_nome_norm ON public.rua_osm (nome_norm);

ALTER TABLE public.rua_osm ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated can read rua_osm"
  ON public.rua_osm FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Admins manage rua_osm"
  ON public.rua_osm FOR ALL
  TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

ALTER TABLE public.nap_faixa_numeracao
  ADD COLUMN IF NOT EXISTS osm_id BIGINT;

CREATE INDEX IF NOT EXISTS idx_nap_faixa_osm_id ON public.nap_faixa_numeracao (osm_id);
