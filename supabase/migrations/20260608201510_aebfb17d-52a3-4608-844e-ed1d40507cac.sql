
CREATE OR REPLACE FUNCTION public.k2cob_msg_detect_pix()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  has_emv boolean;
BEGIN
  IF NEW.direction <> 'outbound' OR NEW.body IS NULL THEN
    RETURN NEW;
  END IF;

  has_emv := NEW.body ~ '000201[0-9A-Za-z\.\-\*\:\+\=\$\%\@\!\#\&]{60,}'
             AND NEW.body ILIKE '%br.gov.bcb.pix%';

  IF NOT has_emv THEN
    RETURN NEW;
  END IF;

  UPDATE public.k2cob_conversations
     SET status = 'aguardando_pagamento',
         pix_sent_at = COALESCE(pix_sent_at, NEW.created_at, now()),
         payment_confirmed_at = NULL,
         payment_checked_at = NULL,
         last_message_at = COALESCE(last_message_at, NEW.created_at, now()),
         updated_at = now()
   WHERE id = NEW.conversation_id
     AND (pix_sent_at IS NULL OR status <> 'aguardando_pagamento');

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_k2cob_msg_detect_pix ON public.k2cob_messages;
CREATE TRIGGER trg_k2cob_msg_detect_pix
AFTER INSERT ON public.k2cob_messages
FOR EACH ROW
EXECUTE FUNCTION public.k2cob_msg_detect_pix();

-- Backfill: qualquer conversa com EMV outbound já registrado promove agora
UPDATE public.k2cob_conversations c
   SET status = 'aguardando_pagamento',
       pix_sent_at = COALESCE(c.pix_sent_at, sub.first_emv_at),
       updated_at = now()
  FROM (
    SELECT m.conversation_id, MIN(m.created_at) AS first_emv_at
      FROM public.k2cob_messages m
     WHERE m.direction = 'outbound'
       AND m.body ~ '000201[0-9A-Za-z\.\-\*\:\+\=\$\%\@\!\#\&]{60,}'
       AND m.body ILIKE '%br.gov.bcb.pix%'
     GROUP BY m.conversation_id
  ) sub
 WHERE c.id = sub.conversation_id
   AND (c.pix_sent_at IS NULL OR c.status NOT IN ('aguardando_pagamento','encerrada'));
