-- Realtime: mensagens e conversas do K2Cob
ALTER TABLE public.k2cob_messages REPLICA IDENTITY FULL;
ALTER TABLE public.k2cob_conversations REPLICA IDENTITY FULL;

DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.k2cob_messages;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.k2cob_conversations;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
END $$;

-- RPC: agente pega uma conversa aguardando para si
CREATE OR REPLACE FUNCTION public.k2cob_claim(_conversation_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _ok int;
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
     AND (status = 'aguardando' OR assigned_to IS NULL);

  GET DIAGNOSTICS _ok = ROW_COUNT;

  UPDATE public.k2cob_assignment_state
     SET last_assigned_user_id = auth.uid(),
         updated_at = now()
   WHERE id = true;

  RETURN _ok > 0;
END;
$$;

GRANT EXECUTE ON FUNCTION public.k2cob_claim(uuid) TO authenticated;