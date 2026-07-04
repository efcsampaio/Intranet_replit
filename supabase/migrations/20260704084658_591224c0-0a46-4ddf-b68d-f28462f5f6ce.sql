
-- 1) Tabela
CREATE TABLE IF NOT EXISTS public.churn_contratos_hist (
  id_contrato bigint PRIMARY KEY,
  id_cliente bigint,
  data_ativacao date,
  data_renovacao date,
  data_cancelamento date,
  fidelidade_meses int,
  status_contrato text,
  synced_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_churn_contratos_hist_cancel ON public.churn_contratos_hist(data_cancelamento);
CREATE INDEX IF NOT EXISTS idx_churn_contratos_hist_renov ON public.churn_contratos_hist(data_renovacao);

GRANT SELECT ON public.churn_contratos_hist TO authenticated;
GRANT ALL ON public.churn_contratos_hist TO service_role;

ALTER TABLE public.churn_contratos_hist ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins read churn_contratos_hist" ON public.churn_contratos_hist;
DROP POLICY IF EXISTS "Admins manage churn_contratos_hist" ON public.churn_contratos_hist;

CREATE POLICY "Admins read churn_contratos_hist"
  ON public.churn_contratos_hist FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins manage churn_contratos_hist"
  ON public.churn_contratos_hist FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

-- 2) Substituir função (assinatura muda → drop necessário)
DROP FUNCTION IF EXISTS public.k2cob_analytics_mensal(integer);

CREATE OR REPLACE FUNCTION public.k2cob_analytics_mensal(p_months integer DEFAULT 12)
 RETURNS TABLE(
   mes date,
   churn_qtd integer,
   churn_pct numeric,
   churn_vigente_qtd integer,
   churn_vigente_pct numeric,
   pagaram_em_dia_qtd integer,
   inadimplentes_qtd integer,
   bloqueados_qtd integer,
   base_ativa_inicio_mes integer
 )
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
  IF _uid IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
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
    SELECT date_trunc('month', c.data_cancelamento)::date AS mes_ref,
           count(*)::int AS qtd,
           count(*) FILTER (
             WHERE h.data_renovacao IS NOT NULL
               AND h.data_renovacao > c.data_cancelamento
           )::int AS qtd_vigente
    FROM public.clientes_ixc c
    LEFT JOIN public.churn_contratos_hist h ON h.id_contrato = c.id_contrato
    WHERE c.data_cancelamento IS NOT NULL
      AND c.data_cancelamento >= _start
      AND c.data_cancelamento < _end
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
    WHERE t.data_vencimento >= _start AND t.data_vencimento < _end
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
    coalesce(c.qtd_vigente, 0) AS churn_vigente_qtd,
    CASE WHEN b.base > 0 THEN round((coalesce(c.qtd_vigente, 0)::numeric / b.base) * 100, 2) ELSE 0 END AS churn_vigente_pct,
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
