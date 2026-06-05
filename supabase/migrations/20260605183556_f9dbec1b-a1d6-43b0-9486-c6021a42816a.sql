UPDATE public.retencao_final_alvo r
SET status = 'responded',
    responded_at = COALESCE(r.responded_at, sub.first_reply_at),
    last_message_at = GREATEST(COALESCE(r.last_message_at, 'epoch'::timestamptz), sub.first_reply_at)
FROM (
  SELECT m.conversation_id, MIN(m.created_at) AS first_reply_at
  FROM public.whatsapp_messages m
  WHERE m.role = 'user'
  GROUP BY m.conversation_id
) sub
WHERE r.conversation_id = sub.conversation_id
  AND r.status = 'sent'
  AND sub.first_reply_at > COALESCE(r.sent_at, 'epoch'::timestamptz);