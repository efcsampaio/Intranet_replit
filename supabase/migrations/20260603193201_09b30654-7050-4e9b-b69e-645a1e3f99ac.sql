
ALTER TABLE public.k2cob_conversations
  ADD COLUMN IF NOT EXISTS outcome text;

CREATE OR REPLACE FUNCTION public.k2cob_close(_conversation_id uuid, _note text DEFAULT NULL::text, _outcome text DEFAULT 'sucesso')
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _assigned uuid;
  _status text;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  IF _outcome NOT IN ('aguardando_pagamento','sucesso','sem_sucesso') THEN
    RAISE EXCEPTION 'invalid_outcome';
  END IF;

  SELECT assigned_to, status INTO _assigned, _status
  FROM public.k2cob_conversations
  WHERE id = _conversation_id
  FOR UPDATE;

  IF _status = 'encerrada' THEN
    RETURN false;
  END IF;

  IF _assigned IS DISTINCT FROM _uid
     AND NOT (has_role(_uid, 'admin'::app_role) OR has_role(_uid, 'cobranca'::app_role)) THEN
    RAISE EXCEPTION 'not_owner';
  END IF;

  IF _outcome = 'aguardando_pagamento' THEN
    -- Não encerra; mantém o atendimento aguardando pagamento e desatribui do operador
    UPDATE public.k2cob_conversations
       SET status = 'aguardando_pagamento',
           outcome = 'aguardando_pagamento',
           closing_note = NULLIF(trim(coalesce(_note, '')), ''),
           updated_at = now()
     WHERE id = _conversation_id;

    INSERT INTO public.k2cob_conversation_events (conversation_id, event_type, from_user_id, note, created_by)
    VALUES (_conversation_id, 'aguardando_pagamento', _assigned, NULLIF(trim(coalesce(_note,'')),''), _uid);
  ELSE
    UPDATE public.k2cob_conversations
       SET status = 'encerrada',
           outcome = _outcome,
           closed_at = now(),
           closed_by = _uid,
           closing_note = NULLIF(trim(coalesce(_note, '')), '')
     WHERE id = _conversation_id;

    INSERT INTO public.k2cob_conversation_events (conversation_id, event_type, from_user_id, note, created_by)
    VALUES (_conversation_id, 'encerrado', _assigned, NULLIF(trim(coalesce(_note,'')),'') || COALESCE(' [' || _outcome || ']',''), _uid);
  END IF;

  RETURN true;
END;
$function$;
