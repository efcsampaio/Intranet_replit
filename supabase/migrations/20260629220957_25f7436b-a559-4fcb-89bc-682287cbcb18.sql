
CREATE OR REPLACE FUNCTION public.k2cob_analytics_mensal(p_months integer DEFAULT 12)
RETURNS TABLE(
  mes date,
  churn_qtd integer,
  churn_pct numeric,
  pagaram_em_dia_qtd integer,
  inadimplentes_qtd integer,
  bloqueados_qtd integer,
  base_ativa_inicio_mes integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
  _email text;
  _has_snapshots boolean;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  SELECT email INTO _email FROM public.profiles WHERE user_id = _uid LIMIT 1;

  IF NOT (public.has_role(_uid, 'admin'::app_role)
          OR lower(coalesce(_email,'')) = 'edson@k2network.com.br') THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT EXISTS(SELECT 1 FROM public.k2cob_carteira_snapshots LIMIT 1) INTO _has_snapshots;

  RETURN QUERY
  WITH meses AS (
    SELECT generate_series(
      date_trunc('month', current_date)::date - ((p_months - 1) || ' months')::interval,
      date_trunc('month', current_date)::date,
      '1 month'::interval
    )::date AS mes
  ),
  churn AS (
    SELECT date_trunc('month', data_cancelamento)::date AS mes, count(*)::int AS qtd
    FROM public.clientes_ixc
    WHERE data_cancelamento IS NOT NULL
    GROUP BY 1
  ),
  base_ini AS (
    SELECT m.mes,
      (
        SELECT count(*)::int FROM public.clientes_ixc c
        WHERE c.data_ativacao IS NOT NULL
          AND c.data_ativacao < m.mes
          AND (c.data_cancelamento IS NULL OR c.data_cancelamento >= m.mes)
      ) AS base
    FROM meses m
  ),
  snap_mes AS (
    SELECT
      date_trunc('month', s.snapshot_date)::date AS mes,
      count(DISTINCT s.id_cliente) FILTER (WHERE s.status_label = 'em_atraso')::int AS inad,
      count(DISTINCT s.id_cliente) FILTER (WHERE s.status_label = 'bloqueio_auto' AND coalesce(s.dias_atraso,0) >= 7)::int AS bloq
    FROM public.k2cob_carteira_snapshots s
    GROUP BY 1
  ),
  alvo_now AS (
    SELECT
      count(DISTINCT ixc_client_id) FILTER (WHERE status_label = 'em_atraso')::int AS inad,
      count(DISTINCT ixc_client_id) FILTER (WHERE status_label = 'bloqueio_auto' AND coalesce(dias_atraso,0) >= 7)::int AS bloq
    FROM public.k2cob_contratos_alvo
  )
  SELECT
    m.mes,
    coalesce(c.qtd, 0) AS churn_qtd,
    CASE WHEN b.base > 0 THEN round((coalesce(c.qtd,0)::numeric / b.base) * 100, 2) ELSE 0 END AS churn_pct,
    0::int AS pagaram_em_dia_qtd,
    CASE
      WHEN _has_snapshots THEN coalesce(sm.inad, 0)
      WHEN m.mes = date_trunc('month', current_date)::date THEN (SELECT inad FROM alvo_now)
      ELSE 0
    END AS inadimplentes_qtd,
    CASE
      WHEN _has_snapshots THEN coalesce(sm.bloq, 0)
      WHEN m.mes = date_trunc('month', current_date)::date THEN (SELECT bloq FROM alvo_now)
      ELSE 0
    END AS bloqueados_qtd,
    coalesce(b.base, 0) AS base_ativa_inicio_mes
  FROM meses m
  LEFT JOIN churn c ON c.mes = m.mes
  LEFT JOIN base_ini b ON b.mes = m.mes
  LEFT JOIN snap_mes sm ON sm.mes = m.mes
  ORDER BY m.mes;
END;
$$;

GRANT EXECUTE ON FUNCTION public.k2cob_analytics_mensal(integer) TO authenticated;
