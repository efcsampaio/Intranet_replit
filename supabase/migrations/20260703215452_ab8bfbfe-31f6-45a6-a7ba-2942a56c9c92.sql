UPDATE public.whatsapp_messages 
SET wa_message_id = (metadata->>'wa_message_id'), 
    status = COALESCE(status,'sent') 
WHERE wa_message_id IS NULL 
  AND metadata->>'kind' = 'lembrete_d1_template' 
  AND metadata->>'wa_message_id' IS NOT NULL;