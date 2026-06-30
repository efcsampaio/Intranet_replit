CREATE OR REPLACE FUNCTION public.k2cob_analytics_mensal(p_months integer DEFAULT 12)
 RETURNS TABLE(mes date, churn_qtd integer, churn_pct numeric, pagaram_em_dia_qtd integer, inadimplentes_qtd integer, bloqueados_qtd integer, base_ativa_inicio_mes integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _email text;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  SELECT email INTO _email FROM public.profiles WHERE user_id = _uid LIMIT 1;

  IF NOT (public.has_role(_uid, 'admin'::app_role)
          OR lower(coalesce(_email,'')) = 'edson@k2network.com.br') THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  RETURN QUERY
  WITH meses AS (
    SELECT generate_series(
      date_trunc('month', current_date)::date - ((p_months - 1) || ' months')::interval,
      date_trunc('month', current_date)::date,
      '1 month'::interval
    )::date AS mes_ref
  ),
  churn AS (
    SELECT date_trunc('month', data_cancelamento)::date AS mes_ref, count(*)::int AS qtd
    FROM public.clientes_ixc
    WHERE data_cancelamento IS NOT NULL
    GROUP BY 1
  ),
  base_ini AS (
    SELECT m.mes_ref,
      (
        SELECT count(*)::int FROM public.clientes_ixc c
        WHERE c.data_ativacao IS NOT NULL
          AND c.data_ativacao < m.mes_ref
          AND (c.data_cancelamento IS NULL OR c.data_cancelamento >= m.mes_ref)
      ) AS base
    FROM meses m
  ),
  tit_mes AS (
    SELECT
      date_trunc('month', t.data_vencimento)::date AS mes_ref,
      t.ixc_contract_id,
      t.data_vencimento,
      t.data_pagamento,
      t.status
    FROM public.k2cob_titulos_historico t
    WHERE t.data_vencimento IS NOT NULL
  ),
  pag_em_dia AS (
    SELECT mes_ref, count(DISTINCT ixc_contract_id)::int AS qtd
    FROM tit_mes
    WHERE data_pagamento IS NOT NULL
      AND data_pagamento <= data_vencimento
    GROUP BY mes_ref
  ),
  inad AS (
    SELECT mes_ref, count(DISTINCT ixc_contract_id)::int AS qtd
    FROM tit_mes
    WHERE (data_pagamento IS NULL OR data_pagamento > data_vencimento)
    GROUP BY mes_ref
  ),
  bloq AS (
    SELECT mes_ref, count(DISTINCT ixc_contract_id)::int AS qtd
    FROM tit_mes
    WHERE (
      (data_pagamento IS NOT NULL AND (data_pagamento - data_vencimento) >= 7)
      OR (data_pagamento IS NULL AND (current_date - data_vencimento) >= 7)
    )
    GROUP BY mes_ref
  )
  SELECT
    m.mes_ref AS mes,
    coalesce(c.qtd, 0) AS churn_qtd,
    CASE WHEN b.base > 0 THEN round((coalesce(c.qtd, 0)::numeric / b.base) * 100, 2) ELSE 0 END AS churn_pct,
    coalesce(p.qtd, 0) AS pagaram_em_dia_qtd,
    coalesce(i.qtd, 0) AS inadimplentes_qtd,
    coalesce(bl.qtd, 0) AS bloqueados_qtd,
    coalesce(b.base, 0) AS base_ativa_inicio_mes
  FROM meses m
  LEFT JOIN churn c ON c.mes_ref = m.mes_ref
  LEFT JOIN base_ini b ON b.mes_ref = m.mes_ref
  LEFT JOIN pag_em_dia p ON p.mes_ref = m.mes_ref
  LEFT JOIN inad i ON i.mes_ref = m.mes_ref
  LEFT JOIN bloq bl ON bl.mes_ref = m.mes_ref
  ORDER BY m.mes_ref ASC;
END;
$function$;