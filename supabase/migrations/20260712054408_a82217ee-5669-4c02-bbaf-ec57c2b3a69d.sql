CREATE TABLE public.k2cob_inadimplencia_baseline (
  ano int NOT NULL,
  mes int NOT NULL,
  id_titulo text NOT NULL,
  id_cliente text,
  valor numeric,
  data_vencimento date,
  data_pagamento date,
  contrato_status text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ano, mes, id_titulo)
);

GRANT SELECT ON public.k2cob_inadimplencia_baseline TO authenticated;
GRANT ALL ON public.k2cob_inadimplencia_baseline TO service_role;

ALTER TABLE public.k2cob_inadimplencia_baseline ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated users can read baseline"
  ON public.k2cob_inadimplencia_baseline
  FOR SELECT
  TO authenticated
  USING (true);

CREATE INDEX idx_baseline_ano_mes ON public.k2cob_inadimplencia_baseline (ano, mes);
CREATE INDEX idx_baseline_pago_em ON public.k2cob_inadimplencia_baseline (ano, mes, data_pagamento);