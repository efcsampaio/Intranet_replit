CREATE OR REPLACE FUNCTION public.lembrete_d1_breakdown_mes(p_mes date DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo'::text))::date)
 RETURNS TABLE(dia_grupo integer, projecao integer, disparado integer, pendente integer, sem_telefone integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  alvo_raw AS (
    SELECT
      EXTRACT(day FROM a.data_vencimento)::int AS d,
      a.dispatch_status
    FROM public.lembrete_vencimento_alvo a
    WHERE a.data_vencimento >= _ini AND a.data_vencimento < _fim
  ),
  alvo AS (
    -- mesmo critério do K2Cob: grupo mais próximo entre 5/10/15/23/30
    SELECT
      (SELECT g FROM (VALUES (5),(10),(15),(23),(30)) v(g)
        ORDER BY abs(v.g - ar.d) ASC, v.g ASC LIMIT 1) AS dia,
      ar.dispatch_status
    FROM alvo_raw ar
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
$function$;