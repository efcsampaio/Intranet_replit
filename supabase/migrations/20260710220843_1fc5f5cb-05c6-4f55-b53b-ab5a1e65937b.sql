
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
  -- Janela do mês (M-2): dia 02 do mês (M-2) até dia 01 do mês (M-1)
  v_universo_ini date := (make_date(p_ano, p_mes, 1) - interval '2 months' + interval '1 day')::date;
  v_universo_fim date := (make_date(p_ano, p_mes, 1) - interval '1 month' + interval '0 day')::date;
  -- Janela do mês (M-3): dia 02 do mês (M-3) até dia 01 do mês (M-2)
  v_subtracao_ini date := (make_date(p_ano, p_mes, 1) - interval '3 months' + interval '1 day')::date;
  v_subtracao_fim date := (make_date(p_ano, p_mes, 1) - interval '2 months' + interval '0 day')::date;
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

  IF v_existe = 0 THEN
    -- Reproduz filtro IXC: Contas a receber + Contrato Ativo + venc na janela do mês (M-2)
    -- Menos clientes que também têm título em aberto na janela do mês (M-3)
    WITH universo AS (
      SELECT DISTINCT c.id_cliente, c.id_contrato
      FROM public.clientes_ixc c
      JOIN public.k2cob_titulos_historico t
        ON t.ixc_cliente_id = c.id_cliente::text
      WHERE c.data_cancelamento IS NULL
        AND c.status_internet <> 'D'
        AND t.status = 'A'
        AND t.data_vencimento BETWEEN v_universo_ini AND v_universo_fim
    ),
    subtracao AS (
      SELECT DISTINCT ixc_cliente_id::bigint AS id_cliente
      FROM public.k2cob_titulos_historico
      WHERE status = 'A'
        AND data_vencimento BETWEEN v_subtracao_ini AND v_subtracao_fim
        AND ixc_cliente_id IS NOT NULL
    )
    INSERT INTO public.k2cob_projecao_inadimplencia_base (ano, mes, ixc_contract_id, dias_atraso_snapshot)
    SELECT p_ano, p_mes, u.id_contrato::text, NULL
    FROM universo u
    WHERE u.id_cliente NOT IN (SELECT id_cliente FROM subtracao)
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
  WHERE b.ano = p_ano AND b.mes = p_mes
    AND ci.status_internet = 'A'
    AND ci.data_cancelamento IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.k2cob_titulos_historico t
      WHERE t.ixc_cliente_id = ci.id_cliente::text
        AND t.status = 'A'
        AND t.data_vencimento BETWEEN v_universo_ini AND v_universo_fim
    );

  proj_cancel := v_proj;
  real_cancel := v_real;
  real_retido := v_retido;
  RETURN NEXT;
END;
$function$;
