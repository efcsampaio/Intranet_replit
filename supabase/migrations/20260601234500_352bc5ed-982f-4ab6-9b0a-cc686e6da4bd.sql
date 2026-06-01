-- Coluna para observação livre opcional ao encerrar
ALTER TABLE public.k2cob_conversations
  ADD COLUMN IF NOT EXISTS closing_note text;

-- ============================================================
-- RPC: encerrar atendimento
-- ============================================================
CREATE OR REPLACE FUNCTION public.k2cob_close(
  _conversation_id uuid,
  _note text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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

  -- Apenas dono atual, admin ou cobranca podem encerrar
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

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.k2cob_close(uuid, text) TO authenticated;

-- ============================================================
-- RPC: transferir atendimento
--   _to_user_id NULL  => devolve para fila (status=aguardando, assigned_to=null)
--   _to_user_id <uid> => transfere para outro agente
-- ============================================================
CREATE OR REPLACE FUNCTION public.k2cob_transfer(
  _conversation_id uuid,
  _to_user_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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
  ELSE
    UPDATE public.k2cob_conversations
       SET assigned_to = _to_user_id,
           assigned_at = now(),
           status = 'em_atendimento'
     WHERE id = _conversation_id;
  END IF;

  RETURN true;
END;
$$;

GRANT EXECUTE ON FUNCTION public.k2cob_transfer(uuid, uuid) TO authenticated;