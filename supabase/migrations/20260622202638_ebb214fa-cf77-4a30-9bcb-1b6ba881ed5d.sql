UPDATE public.k2talks_queues
   SET conversations_table = 'whatsapp_conversations',
       messages_table = 'whatsapp_messages',
       updated_at = now()
 WHERE key = 'renovacao';