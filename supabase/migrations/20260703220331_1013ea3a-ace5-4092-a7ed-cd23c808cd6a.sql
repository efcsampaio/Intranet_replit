-- 1) RPC de estimativa: total de títulos do mês, ignorando os já pagos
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
       WHERE t.data_vencimento >= _ini
         AND t.data_vencimento < _fim
         AND t.data_pagamento IS NULL) AS total_titulos_mes,
    coalesce(count(*) FILTER (WHERE a.dispatch_status = 'pending')::int, 0) AS pending_alvo,
    coalesce(count(*) FILTER (WHERE a.dispatch_status = 'sent')::int, 0) AS sent_alvo,
    coalesce(count(*) FILTER (WHERE a.dispatch_status LIKE 'skipped%')::int, 0) AS skipped_alvo,
    coalesce(count(*) FILTER (WHERE a.dispatch_status NOT IN ('pending','sent') AND a.dispatch_status NOT LIKE 'skipped%')::int, 0) AS outros_alvo
  FROM public.lembrete_vencimento_alvo a
  WHERE a.data_vencimento >= _ini AND a.data_vencimento < _fim;
END;
$$;

-- 2) Backfill: vincula os disparos de teste (outreach) à conversa existente do telefone
UPDATE public.lembrete_vencimento_outreach o
SET conversation_id = wc.id
FROM public.whatsapp_conversations wc
WHERE o.conversation_id IS NULL
  AND wc.phone = o.phone;

-- 3) Cria whatsapp_messages para os disparos que já foram feitos, com status='sent'
--    (delivered/read passados foram perdidos porque a mensagem não existia quando os
--    callbacks chegaram; a partir daqui novos status serão atualizados normalmente).
INSERT INTO public.whatsapp_messages (conversation_id, role, content, wa_message_id, status, metadata, created_at)
SELECT
  o.conversation_id,
  'assistant',
  '[template] Sorte em Dia (lembrete D-1)',
  o.wa_message_id,
  COALESCE(o.wa_status, 'sent'),
  jsonb_build_object(
    'kind', 'lembrete_d1_template',
    'template', o.template_name,
    'wa_message_id', o.wa_message_id,
    'alvo_id', o.alvo_id,
    'backfill', true,
    'persona', 'isabela'
  ),
  o.created_at
FROM public.lembrete_vencimento_outreach o
WHERE o.conversation_id IS NOT NULL
  AND o.wa_message_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.whatsapp_messages m
    WHERE m.wa_message_id = o.wa_message_id
  );

-- 4) Marca alvos "pagos no mês" como skipped_paid para não re-enviarmos
UPDATE public.lembrete_vencimento_alvo a
SET dispatch_status = 'skipped_paid', dispatch_reason = 'paid_current_month'
WHERE a.dispatch_status = 'pending'
  AND EXISTS (
    SELECT 1 FROM public.k2cob_titulos_historico t
    WHERE t.ixc_contract_id = a.ixc_contract_id
      AND t.data_pagamento IS NOT NULL
      AND t.data_vencimento >= date_trunc('month', a.data_vencimento)::date
      AND t.data_vencimento < (date_trunc('month', a.data_vencimento) + interval '1 month')::date
  );