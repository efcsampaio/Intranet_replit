
UPDATE whatsapp_conversations
SET queue_key = 'renovacao',
    human_handoff = true,
    status = 'open',
    closed_at = NULL,
    closed_by = NULL,
    outcome = NULL,
    assigned_to = NULL,
    updated_at = now()
WHERE phone IN (
  '5511986032202','5511963360513','5513996277560','5511958707171',
  '5511988992361','5511954809924','5511984613682','5521983714813'
);

INSERT INTO whatsapp_messages (conversation_id, role, content, metadata, status, created_at)
SELECT id, 'system',
       '🔄 Renovação confirmada via cron — conferir contrato no IXC e mudar o plano. (correção retroativa)',
       jsonb_build_object('type','internal_note','source','retro_fix'),
       'sent', now()
FROM whatsapp_conversations
WHERE phone IN ('5511986032202','5511963360513','5513996277560','5511958707171','5511988992361','5511954809924','5511984613682','5521983714813')
  AND queue_key = 'renovacao';
