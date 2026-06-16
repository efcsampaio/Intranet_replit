
-- K2Cob conversations: lista aberta ordenada por última mensagem
CREATE INDEX IF NOT EXISTS idx_k2cob_conv_open_lastmsg
  ON public.k2cob_conversations (last_message_at DESC NULLS LAST, created_at DESC)
  WHERE status <> 'encerrada';

-- K2Talks conversations: lista por fila ordenada por última mensagem
CREATE INDEX IF NOT EXISTS idx_wa_conv_queue_lastmsg
  ON public.whatsapp_conversations (queue_key, last_message_at DESC NULLS LAST)
  WHERE queue_key IS NOT NULL;

-- whatsapp_messages: lookup por conversa + role (usado em status delivered/read)
CREATE INDEX IF NOT EXISTS idx_wa_messages_conv_role
  ON public.whatsapp_messages (conversation_id, role);

-- clientes_ixc: filtro frequente por status_internet com prefixo_nap
CREATE INDEX IF NOT EXISTS idx_clientes_ixc_status_prefixo
  ON public.clientes_ixc (status_internet, id_contrato)
  WHERE prefixo_nap IS NOT NULL;

ANALYZE public.k2cob_conversations;
ANALYZE public.whatsapp_conversations;
ANALYZE public.whatsapp_messages;
ANALYZE public.clientes_ixc;
