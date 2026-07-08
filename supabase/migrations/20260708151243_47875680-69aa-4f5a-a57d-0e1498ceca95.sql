
CREATE TABLE public.k2cob_projecao_snapshots (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  snapshot_date DATE NOT NULL,
  ano INTEGER NOT NULL,
  mes INTEGER NOT NULL,
  fonte TEXT NOT NULL,
  projetado_cancel INTEGER NOT NULL DEFAULT 0,
  projetado_retido INTEGER NOT NULL DEFAULT 0,
  real_cancel INTEGER NOT NULL DEFAULT 0,
  real_retido INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE (snapshot_date, ano, mes, fonte)
);

CREATE INDEX idx_k2cob_projecao_snapshots_lookup
  ON public.k2cob_projecao_snapshots (ano, mes, snapshot_date);

GRANT SELECT ON public.k2cob_projecao_snapshots TO authenticated;
GRANT ALL ON public.k2cob_projecao_snapshots TO service_role;

ALTER TABLE public.k2cob_projecao_snapshots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated can read projecao snapshots"
  ON public.k2cob_projecao_snapshots FOR SELECT
  TO authenticated USING (true);

CREATE POLICY "Service role manages projecao snapshots"
  ON public.k2cob_projecao_snapshots FOR ALL
  TO service_role USING (true) WITH CHECK (true);
