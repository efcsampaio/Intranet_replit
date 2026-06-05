-- Reconciliar retencao_final_alvo: marcar como 'responded' linhas em 'sent' que já receberam inbound.
-- O webhook não casava o phone (tabela sem DDI 55) e deixou de marcar várias.
UPDATE public.retencao_final_alvo rfa
SET
  status = 'responded',
  responded_at = COALESCE(rfa.responded_at, sub.first_inbound_at),
  last_message_at = GREATEST(COALESCE(rfa.last_message_at, sub.last_inbound_at), sub.last_inbound_at)
FROM (
  SELECT wm.conversation_id,
         MIN(wm.created_at) AS first_inbound_at,
         MAX(wm.created_at) AS last_inbound_at
  FROM public.whatsapp_messages wm
  WHERE wm.role = 'user'
  GROUP BY wm.conversation_id
) sub
WHERE rfa.conversation_id = sub.conversation_id
  AND rfa.status = 'sent';