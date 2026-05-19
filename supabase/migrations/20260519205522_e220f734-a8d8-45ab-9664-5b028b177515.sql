
CREATE TABLE public.nap_faixa_numeracao (
  prefixo_nap TEXT NOT NULL,
  rua TEXT NOT NULL,
  bairro TEXT,
  numero_ini INTEGER NOT NULL,
  numero_fim INTEGER NOT NULL,
  origem TEXT DEFAULT 'monitor_nap',
  criado_em TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (prefixo_nap, rua)
);

ALTER TABLE public.nap_faixa_numeracao ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated can read nap_faixa_numeracao"
  ON public.nap_faixa_numeracao
  FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Admins manage nap_faixa_numeracao"
  ON public.nap_faixa_numeracao
  FOR ALL
  TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));
