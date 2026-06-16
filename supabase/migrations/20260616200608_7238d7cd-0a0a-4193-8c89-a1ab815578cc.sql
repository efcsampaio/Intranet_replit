CREATE OR REPLACE FUNCTION public.k2cob_msg_detect_pix()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  has_emv boolean;
  v_conv_id uuid;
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
         last_message_at = COALESCE(last_message_at, NEW.created_at, now()),
         updated_at = now()
   WHERE id = NEW.conversation_id
     AND (pix_sent_at IS NULL OR status <> 'aguardando_pagamento')
  RETURNING id INTO v_conv_id;

  -- Limpa telemetria de checagem (fora do realtime)
  IF v_conv_id IS NOT NULL THEN
    DELETE FROM public.k2cob_payment_checks WHERE conversation_id = v_conv_id;
  END IF;

  RETURN NEW;
END;
$function$;