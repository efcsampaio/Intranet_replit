
CREATE TABLE public.k2cob_conversation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.k2cob_conversations(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  from_user_id uuid,
  to_user_id uuid,
  note text,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_k2cob_events_conv ON public.k2cob_conversation_events(conversation_id, created_at DESC);

GRANT SELECT, INSERT ON public.k2cob_conversation_events TO authenticated;
GRANT ALL ON public.k2cob_conversation_events TO service_role;

ALTER TABLE public.k2cob_conversation_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Cobranca/admin read events"
  ON public.k2cob_conversation_events
  FOR SELECT
  TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'cobranca'::app_role));

CREATE POLICY "Cobranca/admin insert events"
  ON public.k2cob_conversation_events
  FOR INSERT
  TO authenticated
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'cobranca'::app_role));

ALTER PUBLICATION supabase_realtime ADD TABLE public.k2cob_conversation_events;

-- Update transfer function to log events
CREATE OR REPLACE FUNCTION public.k2cob_transfer(_conversation_id uuid, _to_user_id uuid DEFAULT NULL::uuid, _note text DEFAULT NULL::text)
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

  IF _to_user_id IS NULL THEN
    UPDATE public.k2cob_conversations
       SET assigned_to = NULL,
           assigned_at = NULL,
           status = 'aguardando'
     WHERE id = _conversation_id;

    INSERT INTO public.k2cob_conversation_events (conversation_id, event_type, from_user_id, to_user_id, note, created_by)
    VALUES (_conversation_id, 'devolvido_fila', _assigned, NULL, NULLIF(trim(coalesce(_note,'')),''), _uid);
  ELSE
    UPDATE public.k2cob_conversations
       SET assigned_to = _to_user_id,
           assigned_at = now(),
           status = 'em_atendimento'
     WHERE id = _conversation_id;

    INSERT INTO public.k2cob_conversation_events (conversation_id, event_type, from_user_id, to_user_id, note, created_by)
    VALUES (_conversation_id, 'transferido_agente', _assigned, _to_user_id, NULLIF(trim(coalesce(_note,'')),''), _uid);
  END IF;

  RETURN true;
END;
$function$;

-- Update claim to log
CREATE OR REPLACE FUNCTION public.k2cob_claim(_conversation_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  IF _ok > 0 THEN
    UPDATE public.k2cob_assignment_state
       SET last_assigned_user_id = auth.uid(),
           updated_at = now()
     WHERE id = true;

    INSERT INTO public.k2cob_conversation_events (conversation_id, event_type, to_user_id, created_by)
    VALUES (_conversation_id, 'atendido', auth.uid(), auth.uid());
  END IF;

  RETURN _ok > 0;
END;
$function$;

-- Update close to log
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
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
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

  UPDATE public.k2cob_conversations
     SET status = 'encerrada',
         closed_at = now(),
         closed_by = _uid,
         closing_note = NULLIF(trim(coalesce(_note, '')), '')
   WHERE id = _conversation_id;

  INSERT INTO public.k2cob_conversation_events (conversation_id, event_type, from_user_id, note, created_by)
  VALUES (_conversation_id, 'encerrado', _assigned, NULLIF(trim(coalesce(_note,'')),''), _uid);

  RETURN true;
END;
$function$;
