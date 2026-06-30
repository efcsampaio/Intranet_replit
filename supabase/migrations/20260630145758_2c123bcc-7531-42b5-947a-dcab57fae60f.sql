
CREATE INDEX IF NOT EXISTS idx_clientes_ixc_ativacao ON public.clientes_ixc (data_ativacao) WHERE data_ativacao IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_clientes_ixc_cancelamento ON public.clientes_ixc (data_cancelamento) WHERE data_cancelamento IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_titulos_hist_venc_contract ON public.k2cob_titulos_historico (data_vencimento, ixc_contract_id);

CREATE OR REPLACE FUNCTION public.k2cob_analytics_mensal(p_months integer DEFAULT 12)
 RETURNS TABLE(mes date, churn_qtd integer, churn_pct numeric, pagaram_em_dia_qtd integer, inadimplentes_qtd integer, bloqueados_qtd integer, base_ativa_inicio_mes integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _email text;
  _start date;
  _end date;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  SELECT email INTO _email FROM public.profiles WHERE user_id = _uid LIMIT 1;

  IF NOT (public.has_role(_uid, 'admin'::app_role)
          OR lower(coalesce(_email,'')) = 'edson@k2network.com.br') THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  _start := (date_trunc('month', current_date)::date - ((p_months - 1) || ' months')::interval)::date;
  _end   := (date_trunc('month', current_date)::date + interval '1 month')::date;

  RETURN QUERY
  WITH meses AS (
    SELECT generate_series(_start, date_trunc('month', current_date)::date, '1 month'::interval)::date AS mes_ref
  ),
  churn AS (
    SELECT date_trunc('month', data_cancelamento)::date AS mes_ref, count(*)::int AS qtd
    FROM public.clientes_ixc
    WHERE data_cancelamento IS NOT NULL
      AND data_cancelamento >= _start
      AND data_cancelamento < _end
    GROUP BY 1
  ),
  base_ini AS (
    SELECT m.mes_ref, count(*)::int AS base
    FROM meses m
    JOIN public.clientes_ixc c
      ON c.data_ativacao IS NOT NULL
     AND c.data_ativacao < m.mes_ref
     AND (c.data_cancelamento IS NULL OR c.data_cancelamento >= m.mes_ref)
    GROUP BY m.mes_ref
  ),
  tit_mes AS (
    SELECT
      date_trunc('month', t.data_vencimento)::date AS mes_ref,
      t.ixc_contract_id,
      t.data_vencimento,
      t.data_pagamento
    FROM public.k2cob_titulos_historico t
    WHERE t.data_vencimento >= _start
      AND t.data_vencimento < _end
  ),
  agg AS (
    SELECT
      mes_ref,
      count(DISTINCT ixc_contract_id) FILTER (WHERE data_pagamento IS NOT NULL AND data_pagamento <= data_vencimento)::int AS pag_em_dia,
      count(DISTINCT ixc_contract_id) FILTER (WHERE data_pagamento IS NULL OR data_pagamento > data_vencimento)::int AS inad,
      count(DISTINCT ixc_contract_id) FILTER (WHERE
        (data_pagamento IS NOT NULL AND (data_pagamento - data_vencimento) >= 7)
        OR (data_pagamento IS NULL AND (current_date - data_vencimento) >= 7)
      )::int AS bloq
    FROM tit_mes
    GROUP BY mes_ref
  )
  SELECT
    m.mes_ref AS mes,
    coalesce(c.qtd, 0) AS churn_qtd,
    CASE WHEN b.base > 0 THEN round((coalesce(c.qtd, 0)::numeric / b.base) * 100, 2) ELSE 0 END AS churn_pct,
    coalesce(a.pag_em_dia, 0) AS pagaram_em_dia_qtd,
    coalesce(a.inad, 0) AS inadimplentes_qtd,
    coalesce(a.bloq, 0) AS bloqueados_qtd,
    coalesce(b.base, 0) AS base_ativa_inicio_mes
  FROM meses m
  LEFT JOIN churn c ON c.mes_ref = m.mes_ref
  LEFT JOIN base_ini b ON b.mes_ref = m.mes_ref
  LEFT JOIN agg a ON a.mes_ref = m.mes_ref
  ORDER BY m.mes_ref ASC;
END;
$function$;
