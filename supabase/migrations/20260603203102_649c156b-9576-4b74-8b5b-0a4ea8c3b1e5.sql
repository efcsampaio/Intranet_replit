CREATE TABLE public.k2cob_projecoes_mensais (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ano integer NOT NULL,
  mes integer NOT NULL,
  fonte text NOT NULL,
  projetado_cancel integer NOT NULL DEFAULT 0,
  projetado_retido integer NOT NULL DEFAULT 0,
  real_cancel integer NOT NULL DEFAULT 0,
  real_retido integer NOT NULL DEFAULT 0,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (ano, mes, fonte)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.k2cob_projecoes_mensais TO authenticated;
GRANT ALL ON public.k2cob_projecoes_mensais TO service_role;

ALTER TABLE public.k2cob_projecoes_mensais ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Cobranca/admin/supervisor read projecoes"
  ON public.k2cob_projecoes_mensais
  FOR SELECT
  TO authenticated
  USING (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'cobranca'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
  );

CREATE POLICY "Admin/supervisor insert projecoes"
  ON public.k2cob_projecoes_mensais
  FOR INSERT
  TO authenticated
  WITH CHECK (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
  );

CREATE POLICY "Admin/supervisor update projecoes"
  ON public.k2cob_projecoes_mensais
  FOR UPDATE
  TO authenticated
  USING (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
  )
  WITH CHECK (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
  );

CREATE TRIGGER trg_k2cob_projecoes_updated
  BEFORE UPDATE ON public.k2cob_projecoes_mensais
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();