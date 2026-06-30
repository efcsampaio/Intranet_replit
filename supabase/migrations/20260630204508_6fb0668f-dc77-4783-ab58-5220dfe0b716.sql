UPDATE public.whatsapp_conversations
SET queue_key='renovacao', human_handoff=true, assigned_to=NULL, assigned_at=NULL,
    status='open', last_message_at=now()
WHERE phone='5511984613682' AND queue_key='renov_ia';