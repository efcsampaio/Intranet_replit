CREATE TABLE IF NOT EXISTS public.sync_control (
  id TEXT PRIMARY KEY,
  ultimo_sync_full TIMESTAMPTZ,
  ultimo_sync_incremental TIMESTAMPTZ,
  total_registros_ultimo_sync INTEGER,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.sync_control ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage sync_control"
  ON public.sync_control
  FOR ALL
  TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Authenticated read sync_control"
  ON public.sync_control
  FOR SELECT
  TO authenticated
  USING (true);

INSERT INTO public.sync_control (id) VALUES ('ixc-clientes')
ON CONFLICT (id) DO NOTHING;