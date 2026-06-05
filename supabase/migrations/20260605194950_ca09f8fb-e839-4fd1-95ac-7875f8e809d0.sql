-- Quando operador K2Cob assume conversa, marca whatsapp_conversations.human_handoff=true
-- para que a IA (Cecília) pare de responder por cima do humano.
CREATE OR REPLACE FUNCTION public.k2cob_claim(_conversation_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _ok int;
  _phone text;
BEGIN
  IF NOT (public.has_role(auth.uid(), 'admin'::app_role)
          OR public.has_role(auth.uid(), 'cobranca'::app_role)) THEN
    RAISE EXCEPTION 'sem permissao';
  END IF;

  UPDATE public.k2cob_conversations
     SET assigned_to = auth.uid(),
         assigned_at = now(),
         status = 'em_atendimento'
   WHERE id = _conversation_id
     AND (status = 'aguardando' OR assigned_to IS NULL)
  RETURNING phone INTO _phone;

  GET DIAGNOSTICS _ok = ROW_COUNT;

  IF _ok > 0 THEN
    UPDATE public.k2cob_assignment_state
       SET last_assigned_user_id = auth.uid(),
           updated_at = now()
     WHERE id = true;

    INSERT INTO public.k2cob_conversation_events (conversation_id, event_type, to_user_id, created_by)
    VALUES (_conversation_id, 'atendido', auth.uid(), auth.uid());

    -- Silencia Cecília/IA no CRM enquanto operador K2Cob estiver conduzindo
    IF _phone IS NOT NULL THEN
      UPDATE public.whatsapp_conversations
         SET human_handoff = true,
             status = 'open',
             last_message_at = now()
       WHERE phone = _phone;
    END IF;
  END IF;

  RETURN _ok > 0;
END;
$function$;

-- k2cob_assign_next (round-robin): mesma proteção para handoff
CREATE OR REPLACE FUNCTION public.k2cob_assign_next(_conversation_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _next_user uuid;
  _last uuid;
  _phone text;
BEGIN
  SELECT last_assigned_user_id INTO _last FROM public.k2cob_assignment_state WHERE id = true;

  SELECT user_id INTO _next_user
  FROM public.k2cob_agent_presence
  WHERE status = 'online'
    AND last_heartbeat > now() - interval '90 seconds'
    AND (_last IS NULL OR user_id > _last)
  ORDER BY user_id ASC
  LIMIT 1;

  IF _next_user IS NULL THEN
    SELECT user_id INTO _next_user
    FROM public.k2cob_agent_presence
    WHERE status = 'online'
      AND last_heartbeat > now() - interval '90 seconds'
    ORDER BY user_id ASC
    LIMIT 1;
  END IF;

  IF _next_user IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE public.k2cob_conversations
  SET assigned_to = _next_user,
      assigned_at = now(),
      status = 'em_atendimento'
  WHERE id = _conversation_id
  RETURNING phone INTO _phone;

  UPDATE public.k2cob_assignment_state
  SET last_assigned_user_id = _next_user,
      updated_at = now()
  WHERE id = true;

  IF _phone IS NOT NULL THEN
    UPDATE public.whatsapp_conversations
       SET human_handoff = true,
           status = 'open',
           last_message_at = now()
     WHERE phone = _phone;
  END IF;

  RETURN _next_user;
END;
$function$;

-- Ao encerrar conversa K2Cob, libera o CRM para a IA voltar a responder
CREATE OR REPLACE FUNCTION public.k2cob_close(_conversation_id uuid, _note text DEFAULT NULL::text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _uid uuid := auth.uid();
  _assigned uuid;
  _status text;
  _phone text;
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  SELECT assigned_to, status, phone INTO _assigned, _status, _phone
  FROM public.k2cob_conversations
  WHERE id = _conversation_id
  FOR UPDATE;

  IF _assigned IS NULL THEN
    RAISE EXCEPTION 'not_assigned';
  END IF;

  IF _assigned <> _uid AND NOT public.has_role(_uid, 'admin'::app_role) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  UPDATE public.k2cob_conversations
     SET status = 'encerrada',
         closed_at = now(),
         closed_by = _uid,
         closing_note = COALESCE(_note, closing_note)
   WHERE id = _conversation_id;

  INSERT INTO public.k2cob_conversation_events (conversation_id, event_type, from_user_id, created_by, note)
  VALUES (_conversation_id, 'encerrada', _uid, _uid, _note);

  -- Libera o CRM: IA volta a responder caso o cliente escreva de novo
  IF _phone IS NOT NULL THEN
    UPDATE public.whatsapp_conversations
       SET human_handoff = false
     WHERE phone = _phone;
  END IF;

  RETURN true;
END;
$function$;