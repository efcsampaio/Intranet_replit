
-- 1) Tabela de histórico de títulos do IXC (fn_areceber)
CREATE TABLE IF NOT EXISTS public.k2cob_titulos_historico (
  id BIGSERIAL PRIMARY KEY,
  ixc_titulo_id TEXT NOT NULL UNIQUE,
  ixc_contract_id TEXT,
  ixc_cliente_id TEXT,
  valor NUMERIC(14,2),
  data_vencimento DATE,
  data_pagamento DATE,
  data_baixa DATE,
  status TEXT, -- A (aberto), R (recebido), C (cancelado), etc.
  dia_vencimento SMALLINT, -- 1-31, normalizado para grupo (5/10/15/23/30)
  dia_vencimento_grupo SMALLINT, -- 5/10/15/23/30
  filial_id TEXT,
  pago_em_dia BOOLEAN,
  dias_atraso INTEGER, -- (data_pagamento - data_vencimento) ou (today - vencimento) se em aberto
  raw JSONB,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_titulos_hist_venc ON public.k2cob_titulos_historico(data_vencimento);
CREATE INDEX IF NOT EXISTS idx_titulos_hist_pag ON public.k2cob_titulos_historico(data_pagamento);
CREATE INDEX IF NOT EXISTS idx_titulos_hist_contract ON public.k2cob_titulos_historico(ixc_contract_id);
CREATE INDEX IF NOT EXISTS idx_titulos_hist_status ON public.k2cob_titulos_historico(status);
CREATE INDEX IF NOT EXISTS idx_titulos_hist_diagrupo ON public.k2cob_titulos_historico(dia_vencimento_grupo);

GRANT SELECT ON public.k2cob_titulos_historico TO authenticated;
GRANT ALL ON public.k2cob_titulos_historico TO service_role;

ALTER TABLE public.k2cob_titulos_historico ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins podem ver titulos historicos"
ON public.k2cob_titulos_historico FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin'::app_role)
  OR (SELECT lower(email) FROM public.profiles WHERE user_id = auth.uid()) = 'edson@k2network.com.br'
);

CREATE TRIGGER trg_titulos_hist_updated_at
BEFORE UPDATE ON public.k2cob_titulos_historico
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2) RPC analytics mensal v2: usa títulos para retroatividade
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
  -- Títulos com vencimento dentro do mês
  tit_mes AS (
    SELECT
      date_trunc('month', t.data_vencimento)::date AS mes,
      t.ixc_contract_id,
      t.data_vencimento,
      t.data_pagamento,
      t.status
    FROM public.k2cob_titulos_historico t
    WHERE t.data_vencimento IS NOT NULL
  ),
  pag_em_dia AS (
    SELECT mes, count(DISTINCT ixc_contract_id)::int AS qtd
    FROM tit_mes
    WHERE data_pagamento IS NOT NULL
      AND data_pagamento <= data_vencimento
    GROUP BY mes
  ),
  inad AS (
    -- contrato que passou por atraso em algum dia do mês
    SELECT mes, count(DISTINCT ixc_contract_id)::int AS qtd
    FROM tit_mes
    WHERE (
      data_pagamento IS NULL  -- ainda em aberto (atrasado se venc < hoje)
        OR data_pagamento > data_vencimento
    )
    GROUP BY mes
  ),
  bloq AS (
    -- bloqueado: ficou >=7 dias em atraso em algum momento do mês
    SELECT mes, count(DISTINCT ixc_contract_id)::int AS qtd
    FROM tit_mes
    WHERE (
      (data_pagamento IS NOT NULL AND (data_pagamento - data_vencimento) >= 7)
      OR (data_pagamento IS NULL AND (current_date - data_vencimento) >= 7)
    )
    GROUP BY mes
  )
  SELECT
    m.mes,
    coalesce(c.qtd, 0) AS churn_qtd,
    CASE WHEN b.base > 0 THEN round((coalesce(c.qtd, 0)::numeric / b.base) * 100, 2) ELSE 0 END AS churn_pct,
    coalesce(p.qtd, 0) AS pagaram_em_dia_qtd,
    coalesce(i.qtd, 0) AS inadimplentes_qtd,
    coalesce(bl.qtd, 0) AS bloqueados_qtd,
    coalesce(b.base, 0) AS base_ativa_inicio_mes
  FROM meses m
  LEFT JOIN churn c ON c.mes = m.mes
  LEFT JOIN base_ini b ON b.mes = m.mes
  LEFT JOIN pag_em_dia p ON p.mes = m.mes
  LEFT JOIN inad i ON i.mes = m.mes
  LEFT JOIN bloq bl ON bl.mes = m.mes
  ORDER BY m.mes ASC;
END;
$function$;

-- 3) RPC de breakdown mês a mês por dia de vencimento (5/10/15/23/30)
CREATE OR REPLACE FUNCTION public.k2cob_analytics_mes_breakdown(p_mes date)
RETURNS TABLE(
  dia_grupo smallint,
  pagaram_em_dia_qtd integer,
  inadimplentes_qtd integer,
  bloqueados_qtd integer,
  titulos_total integer
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _email text;
  _ini date := date_trunc('month', p_mes)::date;
  _fim date := (date_trunc('month', p_mes) + interval '1 month')::date;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  SELECT email INTO _email FROM public.profiles WHERE user_id = _uid LIMIT 1;
  IF NOT (public.has_role(_uid, 'admin'::app_role)
          OR lower(coalesce(_email,'')) = 'edson@k2network.com.br') THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  RETURN QUERY
  WITH grupos(dia_grupo) AS (
    VALUES (5::smallint),(10::smallint),(15::smallint),(23::smallint),(30::smallint)
  ),
  tit AS (
    SELECT t.ixc_contract_id,
           t.data_vencimento,
           t.data_pagamento,
           coalesce(t.dia_vencimento_grupo, extract(day from t.data_vencimento)::smallint) AS dg
    FROM public.k2cob_titulos_historico t
    WHERE t.data_vencimento >= _ini
      AND t.data_vencimento < _fim
  )
  SELECT
    g.dia_grupo,
    coalesce(count(DISTINCT t.ixc_contract_id) FILTER (
      WHERE t.data_pagamento IS NOT NULL AND t.data_pagamento <= t.data_vencimento
    )::int, 0) AS pagaram_em_dia_qtd,
    coalesce(count(DISTINCT t.ixc_contract_id) FILTER (
      WHERE t.data_pagamento IS NULL OR t.data_pagamento > t.data_vencimento
    )::int, 0) AS inadimplentes_qtd,
    coalesce(count(DISTINCT t.ixc_contract_id) FILTER (
      WHERE (t.data_pagamento IS NOT NULL AND (t.data_pagamento - t.data_vencimento) >= 7)
         OR (t.data_pagamento IS NULL AND (current_date - t.data_vencimento) >= 7)
    )::int, 0) AS bloqueados_qtd,
    count(t.*)::int AS titulos_total
  FROM grupos g
  LEFT JOIN tit t ON t.dg = g.dia_grupo
  GROUP BY g.dia_grupo
  ORDER BY g.dia_grupo;
END;
$function$;
