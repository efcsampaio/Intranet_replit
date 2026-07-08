CREATE OR REPLACE FUNCTION public.k2cob_projecao_inadimplencia(p_ano integer, p_mes integer)
 RETURNS TABLE(proj_cancel integer, real_cancel integer, real_retido integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  v_fim_mes_atual date;
  v_dias_restantes_mes_atual integer;
BEGIN
  -- Permite service_role (v_uid IS NULL) para snapshots automáticos
  IF v_uid IS NOT NULL AND NOT (
    has_role(v_uid, 'admin'::app_role)
    OR has_role(v_uid, 'supervisor'::app_role)
    OR has_role(v_uid, 'cobranca'::app_role)
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  v_fim_mes_atual := (date_trunc('month', v_hoje) + interval '1 month - 1 day')::date;
  v_dias_restantes_mes_atual := GREATEST(0, v_fim_mes_atual - v_hoje);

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

      INSERT INTO public.k2cob_projecao_inadimplencia_base (ano, mes, ixc_contract_id, dias_atraso_snapshot)
      SELECT p_ano, p_mes, id_contrato::text, NULL
      FROM public.clientes_ixc
      WHERE data_cancelamento BETWEEN v_inicio AND LEAST(v_fim, v_hoje)
      ON CONFLICT (ano, mes, ixc_contract_id) DO NOTHING;
    END IF;

  ELSIF v_inicio > v_hoje THEN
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
        AND COALESCE(dias_atraso, 0) + v_dias_restantes_mes_atual < 90
      ON CONFLICT (ano, mes, ixc_contract_id) DO NOTHING;
    END IF;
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
      OR a.status_label NOT IN ('em_atraso', 'bloqueio_auto')
      OR COALESCE(a.dias_atraso, 0) <= 0
    );

  proj_cancel := v_proj;
  real_cancel := v_real;
  real_retido := v_retido;
  RETURN NEXT;
END;
$function$;