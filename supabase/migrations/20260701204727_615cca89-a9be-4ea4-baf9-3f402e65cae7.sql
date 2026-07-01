
-- 1. can_edit_nap_capacity: papel em vez de e-mails
CREATE OR REPLACE FUNCTION public.can_edit_nap_capacity(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT public.has_role(_user_id, 'admin'::app_role)
      OR public.has_role(_user_id, 'supervisor'::app_role);
$$;

-- 2. k2cob_titulos_historico: remover e-mail fixo
DROP POLICY IF EXISTS "Admins podem ver titulos historicos" ON public.k2cob_titulos_historico;
CREATE POLICY "Admins podem ver titulos historicos"
  ON public.k2cob_titulos_historico FOR SELECT
  USING (public.has_role(auth.uid(), 'admin'::app_role));

-- 3. financeiro_projecoes: restringir leitura
DROP POLICY IF EXISTS "Authenticated can read financeiro_projecoes" ON public.financeiro_projecoes;
CREATE POLICY "Admin/financeiro can read financeiro_projecoes"
  ON public.financeiro_projecoes FOR SELECT
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'financeiro'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
  );

-- 4. liquidez_goals: restringir leitura
DROP POLICY IF EXISTS "Authenticated can read liquidez_goals" ON public.liquidez_goals;
CREATE POLICY "Admin/financeiro can read liquidez_goals"
  ON public.liquidez_goals FOR SELECT
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'financeiro'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
  );

-- 5. sales_goals: restringir leitura aos papéis que operam metas comerciais
DROP POLICY IF EXISTS "Authenticated can read sales_goals" ON public.sales_goals;
CREATE POLICY "Ops can read sales_goals"
  ON public.sales_goals FOR SELECT
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
    OR public.has_role(auth.uid(), 'financeiro'::app_role)
    OR public.has_role(auth.uid(), 'comercial'::app_role)
    OR public.has_role(auth.uid(), 'pap'::app_role)
  );

-- 6. clientes_geolocalizacao: política SELECT explícita + revogar PUBLIC/anon
CREATE POLICY "Ops can read clientes_geolocalizacao"
  ON public.clientes_geolocalizacao FOR SELECT
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
    OR public.has_role(auth.uid(), 'noc'::app_role)
  );
REVOKE ALL ON public.clientes_geolocalizacao FROM PUBLIC;
REVOKE ALL ON public.clientes_geolocalizacao FROM anon;
