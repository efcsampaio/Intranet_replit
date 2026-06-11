
CREATE OR REPLACE FUNCTION public.k2cob_projecao_inadimplencia_lista(
  p_ano integer,
  p_mes integer,
  p_kind text
)
RETURNS TABLE(
  ixc_contract_id text,
  client_name text,
  phone text,
  valor_em_aberto numeric,
  dias_atraso integer,
  data_ativacao date
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inicio date := make_date(p_ano, p_mes, 1);
  v_fim date := (make_date(p_ano, p_mes, 1) + interval '1 month - 1 day')::date;
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF NOT (
    has_role(v_uid, 'admin'::app_role)
    OR has_role(v_uid, 'supervisor'::app_role)
    OR has_role(v_uid, 'cobranca'::app_role)
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  IF p_kind = 'cancelados' THEN
    RETURN QUERY
      SELECT
        b.ixc_contract_id,
        COALESCE(a.client_name, ci.nome) AS client_name,
        a.phone,
        a.valor_em_aberto,
        COALESCE(a.dias_atraso, b.dias_atraso_snapshot) AS dias_atraso,
        COALESCE(a.data_ativacao, ci.data_ativacao) AS data_ativacao
      FROM public.k2cob_projecao_inadimplencia_base b
      JOIN public.clientes_ixc ci ON ci.id_contrato::text = b.ixc_contract_id
      LEFT JOIN public.k2cob_contratos_alvo a ON a.ixc_contract_id = b.ixc_contract_id
      WHERE b.ano = p_ano AND b.mes = p_mes
        AND (
          ci.status_internet = 'D'
          OR (ci.data_cancelamento IS NOT NULL AND ci.data_cancelamento BETWEEN v_inicio AND LEAST(v_fim, v_hoje))
        )
      ORDER BY COALESCE(a.dias_atraso, b.dias_atraso_snapshot) DESC NULLS LAST;
  ELSIF p_kind = 'retidos' THEN
    RETURN QUERY
      SELECT
        b.ixc_contract_id,
        COALESCE(a.client_name, ci.nome) AS client_name,
        a.phone,
        a.valor_em_aberto,
        COALESCE(a.dias_atraso, b.dias_atraso_snapshot) AS dias_atraso,
        COALESCE(a.data_ativacao, ci.data_ativacao) AS data_ativacao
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
        )
      ORDER BY COALESCE(a.dias_atraso, b.dias_atraso_snapshot) DESC NULLS LAST;
  ELSE
    -- projetados (default): toda a base congelada
    RETURN QUERY
      SELECT
        b.ixc_contract_id,
        COALESCE(a.client_name, ci.nome) AS client_name,
        a.phone,
        a.valor_em_aberto,
        COALESCE(a.dias_atraso, b.dias_atraso_snapshot) AS dias_atraso,
        COALESCE(a.data_ativacao, ci.data_ativacao) AS data_ativacao
      FROM public.k2cob_projecao_inadimplencia_base b
      LEFT JOIN public.clientes_ixc ci ON ci.id_contrato::text = b.ixc_contract_id
      LEFT JOIN public.k2cob_contratos_alvo a ON a.ixc_contract_id = b.ixc_contract_id
      WHERE b.ano = p_ano AND b.mes = p_mes
      ORDER BY COALESCE(a.dias_atraso, b.dias_atraso_snapshot) DESC NULLS LAST;
  END IF;
END;
$$;

GRANT EXECUTE ON FUNCTION public.k2cob_projecao_inadimplencia_lista(integer, integer, text) TO authenticated;
