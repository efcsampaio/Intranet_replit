
CREATE OR REPLACE FUNCTION public.lembrete_d1_breakdown_mes(p_mes date DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo'::text))::date)
RETURNS TABLE(
  dia_grupo int,
  projecao int,
  disparado int,
  pendente int,
  sem_telefone int
)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _uid uuid := auth.uid();
  _ini date := date_trunc('month', p_mes)::date;
  _fim date := (date_trunc('month', p_mes) + interval '1 month')::date;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF NOT (public.has_role(_uid, 'admin'::app_role)
          OR public.has_role(_uid, 'cobranca'::app_role)
          OR public.has_role(_uid, 'supervisor'::app_role)
          OR public.is_k2talks_queue_member('lembrete_d1'::text)) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  RETURN QUERY
  WITH grupos AS (
    SELECT unnest(ARRAY[5,10,15,23,30])::int AS dia
  ),
  proj AS (
    SELECT t.dia_vencimento_grupo::int AS dia, count(*)::int AS n
    FROM public.k2cob_titulos_historico t
    WHERE t.data_vencimento >= _ini
      AND t.data_vencimento < _fim
      AND t.data_pagamento IS NULL
      AND upper(coalesce(t.status,'')) IN ('A','P')
      AND t.dia_vencimento_grupo IN (5,10,15,23,30)
    GROUP BY 1
  ),
  alvo AS (
    SELECT
      CASE EXTRACT(day FROM a.data_vencimento)::int
        WHEN 5 THEN 5 WHEN 6 THEN 5 WHEN 7 THEN 5
        WHEN 10 THEN 10 WHEN 11 THEN 10 WHEN 12 THEN 10
        WHEN 15 THEN 15 WHEN 16 THEN 15 WHEN 17 THEN 15
        WHEN 23 THEN 23 WHEN 24 THEN 23 WHEN 25 THEN 23
        WHEN 30 THEN 30 WHEN 31 THEN 30 WHEN 1 THEN 30
        ELSE NULL END AS dia,
      a.dispatch_status
    FROM public.lembrete_vencimento_alvo a
    WHERE a.data_vencimento >= _ini AND a.data_vencimento < _fim
  ),
  alvo_agg AS (
    SELECT
      dia,
      count(*) FILTER (WHERE dispatch_status = 'sent')::int AS disparado,
      count(*) FILTER (WHERE dispatch_status = 'pending')::int AS pendente,
      count(*) FILTER (WHERE dispatch_status LIKE 'skipped%')::int AS sem_telefone
    FROM alvo
    WHERE dia IS NOT NULL
    GROUP BY dia
  )
  SELECT
    g.dia AS dia_grupo,
    coalesce(p.n, 0) AS projecao,
    coalesce(a.disparado, 0) AS disparado,
    coalesce(a.pendente, 0) AS pendente,
    coalesce(a.sem_telefone, 0) AS sem_telefone
  FROM grupos g
  LEFT JOIN proj p ON p.dia = g.dia
  LEFT JOIN alvo_agg a ON a.dia = g.dia
  ORDER BY g.dia;
END;
$$;

-- Atualiza total mensal para considerar apenas títulos abertos (não pagos, status ativo)
-- nos 5 grupos de vencimento — número muito mais próximo do PDF de cobrança.
CREATE OR REPLACE FUNCTION public.lembrete_d1_estimativa_mes(p_mes date DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo'::text))::date)
RETURNS TABLE(total_titulos_mes integer, pending_alvo integer, sent_alvo integer, skipped_alvo integer, outros_alvo integer)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _uid uuid := auth.uid();
  _ini date := date_trunc('month', p_mes)::date;
  _fim date := (date_trunc('month', p_mes) + interval '1 month')::date;
BEGIN
  IF _uid IS NULL THEN RAISE EXCEPTION 'not_authenticated'; END IF;
  IF NOT (public.has_role(_uid, 'admin'::app_role)
          OR public.has_role(_uid, 'cobranca'::app_role)
          OR public.has_role(_uid, 'supervisor'::app_role)
          OR public.is_k2talks_queue_member('lembrete_d1'::text)) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  RETURN QUERY
  SELECT
    (SELECT count(*)::int FROM public.k2cob_titulos_historico t
       WHERE t.data_vencimento >= _ini
         AND t.data_vencimento < _fim
         AND t.data_pagamento IS NULL
         AND upper(coalesce(t.status,'')) IN ('A','P')
         AND t.dia_vencimento_grupo IN (5,10,15,23,30)
    ) AS total_titulos_mes,
    coalesce(count(*) FILTER (WHERE a.dispatch_status = 'pending')::int, 0) AS pending_alvo,
    coalesce(count(*) FILTER (WHERE a.dispatch_status = 'sent')::int, 0) AS sent_alvo,
    coalesce(count(*) FILTER (WHERE a.dispatch_status LIKE 'skipped%')::int, 0) AS skipped_alvo,
    coalesce(count(*) FILTER (WHERE a.dispatch_status NOT IN ('pending','sent') AND a.dispatch_status NOT LIKE 'skipped%')::int, 0) AS outros_alvo
  FROM public.lembrete_vencimento_alvo a
  WHERE a.data_vencimento >= _ini AND a.data_vencimento < _fim;
END;
$$;

GRANT EXECUTE ON FUNCTION public.lembrete_d1_breakdown_mes(date) TO authenticated;
