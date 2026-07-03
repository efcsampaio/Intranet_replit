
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
  WITH proj AS (
    SELECT count(*)::int AS total
    FROM public.k2cob_titulos_historico t
    WHERE t.data_vencimento >= _ini AND t.data_vencimento < _fim
      AND t.data_pagamento IS NULL
      AND upper(coalesce(t.status,'')) IN ('A','P')
      AND t.dia_vencimento_grupo IN (5,10,15,23,30)
  ),
  alvo AS (
    SELECT a.dispatch_status,
           EXISTS (
             SELECT 1 FROM public.k2cob_titulos_historico t
             WHERE t.ixc_contract_id = a.ixc_contract_id
               AND t.data_vencimento = a.data_vencimento
               AND t.data_pagamento IS NULL
               AND upper(coalesce(t.status,'')) IN ('A','P')
           ) AS titulo_valido
    FROM public.lembrete_vencimento_alvo a
    WHERE a.data_vencimento >= _ini AND a.data_vencimento < _fim
  )
  SELECT
    (SELECT total FROM proj) AS total_titulos_mes,
    coalesce(count(*) FILTER (WHERE dispatch_status = 'pending' AND titulo_valido)::int, 0) AS pending_alvo,
    coalesce(count(*) FILTER (WHERE dispatch_status = 'sent')::int, 0) AS sent_alvo,
    coalesce(count(*) FILTER (WHERE dispatch_status LIKE 'skipped%' OR (dispatch_status='pending' AND NOT titulo_valido))::int, 0) AS skipped_alvo,
    coalesce(count(*) FILTER (WHERE dispatch_status NOT IN ('pending','sent') AND dispatch_status NOT LIKE 'skipped%')::int, 0) AS outros_alvo
  FROM alvo;
END;
$$;

-- Sobrescreve o placeholder do backfill pelo texto real do template
UPDATE public.whatsapp_messages m
SET content =
  'Olá, ' || COALESCE(
    NULLIF(split_part(regexp_replace(coalesce(a.client_name,''), '\s+', ' ', 'g'), ' ', 1), ''),
    'cliente'
  ) || E'! seu boleto da internet K2 está próximo do vencimento.\n\n' ||
  E'Com a campanha *Sua Sorte em Dia*, são 10 ganhadores por mês levando prêmios de até R$ 500 em dinheiro.\n\n' ||
  E'⏰ Pagar em dia você já garante sua participação\n' ||
  E'✔️ Mantenha sua fatura K2 em dia.\n' ||
  E'✔️ Receba seu número da sorte passando o mês sem atraso.\n' ||
  E'✔️ Concorra aos prêmios!\n\n' ||
  E'A participação é automática: fechou o mês sem atraso, já está concorrendo.\n\n' ||
  E'Regulamento: k2network.com.br/sorteemdia\n\n' ||
  E'[botões]  Clique para gerar PIX  |  Falar com atendente'
FROM public.lembrete_vencimento_outreach o
LEFT JOIN public.lembrete_vencimento_alvo a ON a.id = o.alvo_id
WHERE m.wa_message_id = o.wa_message_id
  AND m.content = '[template] Sorte em Dia (lembrete D-1)';
