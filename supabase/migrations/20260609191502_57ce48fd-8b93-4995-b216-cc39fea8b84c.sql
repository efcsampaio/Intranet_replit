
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
          OR public.has_role(auth.uid(), 'cobranca'::app_role)
          OR public.has_role(auth.uid(), 'supervisor'::app_role)) THEN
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
