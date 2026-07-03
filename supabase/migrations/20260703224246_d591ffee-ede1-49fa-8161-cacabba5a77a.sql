-- Reclassifica os disparos D-1 sem interação: saem de 'closed' e voltam para 'aguardando'.
-- Assim só ficam em "Encerradas" as conversas realmente finalizadas (PIX enviado / operador).
UPDATE public.whatsapp_conversations wc
SET status = 'aguardando'
WHERE wc.queue_key = 'lembrete_d1'
  AND wc.status IN ('closed','encerrada','encerrado','finalizado','finalizada')
  AND wc.human_handoff = false
  AND wc.assigned_to IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.whatsapp_messages m
    WHERE m.conversation_id = wc.id AND m.role = 'user'
  );