
-- Limpa baselines do mês corrente e futuros para recomputo com a nova regra.
DELETE FROM public.k2cob_projecao_inadimplencia_base
WHERE make_date(ano, mes, 1) >= date_trunc('month', (now() AT TIME ZONE 'America/Sao_Paulo')::date);

CREATE OR REPLACE FUNCTION public.k2cob_projecao_inadimplencia(p_ano integer, p_mes integer)
RETURNS TABLE(proj_cancel integer, real_cancel integer, real_retido integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_inicio date := make_date(p_ano, p_mes, 1);
  v_fim date := (v_inicio + interval '1 month - 1 day')::date;
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_universo_ini date := (v_inicio - interval '2 months')::date;
  v_universo_fim date := (v_universo_ini + interval '1 month - 1 day')::date;
  v_subtracao_ini date := (v_inicio - interval '3 months')::date;
  v_subtracao_fim date := (v_subtracao_ini + interval '1 month - 1 day')::date;
  v_existe integer;
  v_proj integer := 0;
  v_real integer := 0;
  v_retido integer := 0;
BEGIN
  IF v_uid IS NOT NULL AND NOT (
    has_role(v_uid, 'admin'::app_role)
    OR has_role(v_uid, 'supervisor'::app_role)
    OR has_role(v_uid, 'cobranca'::app_role)
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT COUNT(*) INTO v_existe
  FROM public.k2cob_projecao_inadimplencia_base
  WHERE ano = p_ano AND mes = p_mes;

  -- (Re)popula baseline apenas se ainda não existe
  IF v_existe = 0 THEN
    WITH universo AS (
      SELECT DISTINCT a.ixc_contract_id, a.ixc_client_id
      FROM public.k2cob_contratos_alvo a
      JOIN public.k2cob_titulos_historico t
        ON t.ixc_cliente_id = a.ixc_client_id
      WHERE a.status_label IN ('em_atraso','bloqueio_auto')
        AND t.status = 'A'
        AND t.data_vencimento BETWEEN v_universo_ini AND v_universo_fim
    ),
    subtracao AS (
      SELECT DISTINCT t.ixc_cliente_id
      FROM public.k2cob_titulos_historico t
      WHERE t.status = 'A'
        AND t.data_vencimento BETWEEN v_subtracao_ini AND v_subtracao_fim
    )
    INSERT INTO public.k2cob_projecao_inadimplencia_base (ano, mes, ixc_contract_id, dias_atraso_snapshot)
    SELECT p_ano, p_mes, u.ixc_contract_id, NULL
    FROM universo u
    WHERE u.ixc_client_id NOT IN (SELECT ixc_cliente_id FROM subtracao WHERE ixc_cliente_id IS NOT NULL)
    ON CONFLICT (ano, mes, ixc_contract_id) DO NOTHING;
  END IF;

  SELECT COUNT(*)::int INTO v_proj
  FROM public.k2cob_projecao_inadimplencia_base
  WHERE ano = p_ano AND mes = p_mes;

  SELECT COUNT(*)::int INTO v_real
  FROM public.k2cob_projecao_inadimplencia_base b
  JOIN public.clientes_ixc ci ON ci.id_contrato::text = b.ixc_contract_id
  WHERE b.ano = p_ano AND b.mes = p_mes
    AND (
      ci.status_internet = 'D'
      OR (ci.data_cancelamento IS NOT NULL AND ci.data_cancelamento <= LEAST(v_fim, v_hoje))
    );

  SELECT COUNT(*)::int INTO v_retido
  FROM public.k2cob_projecao_inadimplencia_base b
  JOIN public.clientes_ixc ci ON ci.id_contrato::text = b.ixc_contract_id
  LEFT JOIN public.k2cob_contratos_alvo a ON a.ixc_contract_id = b.ixc_contract_id
  WHERE b.ano = p_ano AND b.mes = p_mes
    AND ci.status_internet = 'A'
    AND ci.data_cancelamento IS NULL
    AND (
      a.ixc_contract_id IS NULL
      OR a.status_label NOT IN ('em_atraso','bloqueio_auto')
      OR COALESCE(a.dias_atraso, 0) <= 0
    );

  proj_cancel := v_proj;
  real_cancel := v_real;
  real_retido := v_retido;
  RETURN NEXT;
END;
$function$;
