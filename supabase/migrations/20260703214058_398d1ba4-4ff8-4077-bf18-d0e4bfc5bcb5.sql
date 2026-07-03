
CREATE OR REPLACE FUNCTION public.lembrete_d1_estimativa_mes(p_mes date DEFAULT (now() AT TIME ZONE 'America/Sao_Paulo')::date)
RETURNS TABLE(
  total_titulos_mes integer,
  pending_alvo integer,
  sent_alvo integer,
  skipped_alvo integer,
  outros_alvo integer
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
  SELECT
    (SELECT count(*)::int FROM public.k2cob_titulos_historico t
       WHERE t.data_vencimento >= _ini AND t.data_vencimento < _fim) AS total_titulos_mes,
    coalesce(count(*) FILTER (WHERE a.dispatch_status = 'pending')::int, 0) AS pending_alvo,
    coalesce(count(*) FILTER (WHERE a.dispatch_status = 'sent')::int, 0) AS sent_alvo,
    coalesce(count(*) FILTER (WHERE a.dispatch_status LIKE 'skipped%')::int, 0) AS skipped_alvo,
    coalesce(count(*) FILTER (WHERE a.dispatch_status NOT IN ('pending','sent') AND a.dispatch_status NOT LIKE 'skipped%')::int, 0) AS outros_alvo
  FROM public.lembrete_vencimento_alvo a
  WHERE a.data_vencimento >= _ini AND a.data_vencimento < _fim;
END;
$$;

GRANT EXECUTE ON FUNCTION public.lembrete_d1_estimativa_mes(date) TO authenticated;
