-- Backfill: marca button_clicked dos disparos de hoje da campanha Assinatura 72h+
-- que ficaram NULL por causa do enum incompleto (agora já corrigido).
UPDATE renovacao_outreach ro
SET button_clicked = CASE
  WHEN sub.content ILIKE 'assinar agora%'
    OR sub.content ILIKE 'sim, quero renovar%' THEN 'assinar_agora'::renovacao_outreach_button
  WHEN sub.content ILIKE 'n_o quero%presente%'
    OR sub.content ILIKE 'nao quero%presente%'
    OR sub.content ILIKE 'não quero%presente%' THEN 'recusa_presente'::renovacao_outreach_button
END
FROM (
  SELECT ro2.id, wm.content
  FROM renovacao_outreach ro2
  JOIN whatsapp_conversations wc ON wc.phone = ro2.phone
  JOIN LATERAL (
    SELECT * FROM whatsapp_messages
    WHERE conversation_id = wc.id AND role='user'
      AND metadata->>'message_type'='button'
      AND created_at > ro2.sent_at
    ORDER BY created_at ASC LIMIT 1
  ) wm ON true
  WHERE ro2.template_name='renov_ia_assinatura_72h'
    AND ro2.sent_at >= (current_date AT TIME ZONE 'America/Sao_Paulo')::timestamptz
    AND ro2.replied_at IS NOT NULL
    AND ro2.button_clicked IS NULL
) sub
WHERE ro.id = sub.id
  AND (
    sub.content ILIKE 'assinar agora%'
    OR sub.content ILIKE 'sim, quero renovar%'
    OR sub.content ILIKE 'nao quero%presente%'
    OR sub.content ILIKE 'não quero%presente%'
  );