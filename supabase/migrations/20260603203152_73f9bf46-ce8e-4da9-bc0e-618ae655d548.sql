CREATE OR REPLACE FUNCTION public.k2cob_projecao_inadimplencia(p_ano integer, p_mes integer)
RETURNS TABLE (proj_cancel integer, real_cancel integer)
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
  v_proj integer := 0;
  v_real integer := 0;
BEGIN
  IF NOT (
    has_role(v_uid, 'admin'::app_role)
    OR has_role(v_uid, 'supervisor'::app_role)
    OR has_role(v_uid, 'cobranca'::app_role)
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  -- Projeção: só faz sentido para o mês corrente (snapshot atual)
  IF v_hoje BETWEEN v_inicio AND v_fim THEN
    v_dias_restantes := GREATEST(0, (v_fim - v_hoje));
    SELECT COUNT(*)::int INTO v_proj
    FROM public.k2cob_contratos_alvo
    WHERE status_label = 'bloqueio_auto'
      AND COALESCE(dias_atraso, 0) + v_dias_restantes >= 90;
  END IF;

  -- Real: cancelamentos do IXC no mês solicitado
  SELECT COUNT(*)::int INTO v_real
  FROM public.clientes_ixc
  WHERE data_cancelamento BETWEEN v_inicio AND LEAST(v_fim, v_hoje);

  proj_cancel := v_proj;
  real_cancel := v_real;
  RETURN NEXT;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.k2cob_projecao_inadimplencia(integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.k2cob_projecao_inadimplencia(integer, integer) TO authenticated;