CREATE OR REPLACE FUNCTION public.k2cob_churn_vigente_motivos(p_mes date)
RETURNS TABLE(fonte text, qtd integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH base AS (
    SELECT
      h.id_contrato,
      h.data_cancelamento,
      lower(coalesce(h.motivo_cancelamento, '')) AS motivo_raw
    FROM public.churn_contratos_hist h
    WHERE h.data_cancelamento IS NOT NULL
      AND date_trunc('month', h.data_cancelamento)::date = date_trunc('month', p_mes)::date
      AND h.data_renovacao IS NOT NULL
      AND h.data_cancelamento >= h.data_renovacao
      AND h.data_cancelamento < (h.data_renovacao + interval '12 months')::date
  ), inad_flag AS (
    SELECT b.id_contrato,
      EXISTS (
        SELECT 1 FROM public.k2cob_titulos_historico t
        WHERE t.ixc_contract_id = b.id_contrato::text
          AND t.data_vencimento IS NOT NULL
          AND (t.data_pagamento IS NULL OR t.data_pagamento > b.data_cancelamento)
          AND (b.data_cancelamento - t.data_vencimento) >= 90
      ) AS is_inad
    FROM base b
  ), classified AS (
    SELECT
      CASE
        WHEN i.is_inad THEN 'inadimplencia'
        WHEN b.motivo_raw ~ '(mudan[çc]a|endere[çc]o|mudou|transfer[êe]ncia)' THEN 'mudanca_endereco'
        WHEN b.motivo_raw ~ '(insatisfa|reclama|lento|instab|p[ée]ssim|ruim|qualidade|suporte|atendimento)' THEN 'insatisfacao'
        WHEN b.motivo_raw ~ '(inadimpl|d[íi]vida|atraso|n[ãa]o pag|falta de pag|financeiro|desemprego|sem condi)' THEN 'inadimplencia'
        ELSE 'outros'
      END AS fonte
    FROM base b
    JOIN inad_flag i USING (id_contrato)
  )
  SELECT fonte, count(*)::int AS qtd
  FROM classified
  GROUP BY fonte
  ORDER BY qtd DESC;
$$;

REVOKE ALL ON FUNCTION public.k2cob_churn_vigente_motivos(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.k2cob_churn_vigente_motivos(date) TO authenticated, service_role;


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
  IF NOT (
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