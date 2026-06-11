
-- Tabela base de clientes inadimplentes projetados para cancelamento naquele mês (snapshot frozen)
CREATE TABLE IF NOT EXISTS public.k2cob_projecao_inadimplencia_base (
  ano integer NOT NULL,
  mes integer NOT NULL,
  ixc_contract_id text NOT NULL,
  dias_atraso_snapshot integer,
  snapshot_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ano, mes, ixc_contract_id)
);

GRANT SELECT ON public.k2cob_projecao_inadimplencia_base TO authenticated;
GRANT ALL ON public.k2cob_projecao_inadimplencia_base TO service_role;
ALTER TABLE public.k2cob_projecao_inadimplencia_base ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Cobranca/admin read projecao base"
  ON public.k2cob_projecao_inadimplencia_base FOR SELECT TO authenticated
  USING (has_role(auth.uid(),'admin'::app_role) OR has_role(auth.uid(),'supervisor'::app_role) OR has_role(auth.uid(),'cobranca'::app_role));

CREATE INDEX IF NOT EXISTS idx_k2cob_proj_base_anomes ON public.k2cob_projecao_inadimplencia_base (ano, mes);

-- Substitui a RPC: congela a base no 1º acesso do mês e retorna proj/real/retido a partir dela
DROP FUNCTION IF EXISTS public.k2cob_projecao_inadimplencia(integer, integer);

CREATE OR REPLACE FUNCTION public.k2cob_projecao_inadimplencia(p_ano integer, p_mes integer)
RETURNS TABLE (proj_cancel integer, real_cancel integer, real_retido integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inicio date := make_date(p_ano, p_mes, 1);
  v_fim date := (make_date(p_ano, p_mes, 1) + interval '1 month - 1 day')::date;
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_dias_restantes integer;
  v_existe integer;
  v_proj integer := 0;
  v_real integer := 0;
  v_retido integer := 0;
BEGIN
  IF NOT (
    has_role(v_uid, 'admin'::app_role)
    OR has_role(v_uid, 'supervisor'::app_role)
    OR has_role(v_uid, 'cobranca'::app_role)
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- Lazy snapshot da base, apenas para o mês corrente e apenas se ainda não existe
  IF v_hoje BETWEEN v_inicio AND v_fim THEN
    SELECT COUNT(*) INTO v_existe
    FROM public.k2cob_projecao_inadimplencia_base
    WHERE ano = p_ano AND mes = p_mes;

    IF v_existe = 0 THEN
      v_dias_restantes := GREATEST(0, (v_fim - v_hoje));
      INSERT INTO public.k2cob_projecao_inadimplencia_base (ano, mes, ixc_contract_id, dias_atraso_snapshot)
      SELECT p_ano, p_mes, ixc_contract_id, COALESCE(dias_atraso, 0)
      FROM public.k2cob_contratos_alvo
      WHERE status_label IN ('bloqueio_auto', 'em_atraso')
        AND COALESCE(dias_atraso, 0) + v_dias_restantes >= 90
      ON CONFLICT (ano, mes, ixc_contract_id) DO NOTHING;
    END IF;
  END IF;

  -- Projeção: tamanho da base (frozen)
  SELECT COUNT(*)::int INTO v_proj
  FROM public.k2cob_projecao_inadimplencia_base
  WHERE ano = p_ano AND mes = p_mes;

  -- Real cancelados: contratos da base que foram cancelados no IXC dentro do mês
  SELECT COUNT(*)::int INTO v_real
  FROM public.k2cob_projecao_inadimplencia_base b
  JOIN public.clientes_ixc ci ON ci.id_contrato::text = b.ixc_contract_id
  WHERE b.ano = p_ano AND b.mes = p_mes
    AND ci.data_cancelamento BETWEEN v_inicio AND LEAST(v_fim, v_hoje);

  -- Retidos: contratos da base que estão ativos e sem dívida em atraso
  SELECT COUNT(*)::int INTO v_retido
  FROM public.k2cob_projecao_inadimplencia_base b
  JOIN public.clientes_ixc ci ON ci.id_contrato::text = b.ixc_contract_id
  LEFT JOIN public.k2cob_contratos_alvo a ON a.ixc_contract_id = b.ixc_contract_id
  WHERE b.ano = p_ano AND b.mes = p_mes
    AND ci.status_internet = 'A'
    AND ci.data_cancelamento IS NULL
    AND (
      a.ixc_contract_id IS NULL
      OR a.status_label NOT IN ('em_atraso', 'bloqueio_auto')
      OR COALESCE(a.dias_atraso, 0) <= 0
    );

  proj_cancel := v_proj;
  real_cancel := v_real;
  real_retido := v_retido;
  RETURN NEXT;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.k2cob_projecao_inadimplencia(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.k2cob_projecao_inadimplencia(integer, integer) TO authenticated;
