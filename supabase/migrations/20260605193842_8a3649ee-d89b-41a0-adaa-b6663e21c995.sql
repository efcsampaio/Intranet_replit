
-- Add columns to k2cob_messages to track imported history from whatsapp_messages
ALTER TABLE public.k2cob_messages
  ADD COLUMN IF NOT EXISTS imported_from text,
  ADD COLUMN IF NOT EXISTS imported_at timestamptz,
  ADD COLUMN IF NOT EXISTS original_created_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_k2cob_msg_imported_from
  ON public.k2cob_messages (conversation_id, imported_from)
  WHERE imported_from IS NOT NULL;

-- Function to import last N days of whatsapp_messages into a k2cob conversation.
-- Idempotent: if the conversation already has imported history for the same origin, no-op.
CREATE OR REPLACE FUNCTION public.k2cob_import_history(
  _conversation_id uuid,
  _phone text,
  _origin text,
  _days integer DEFAULT 7
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _existing int;
  _inserted int := 0;
  _cutoff timestamptz := now() - make_interval(days => GREATEST(1, _days));
BEGIN
  IF _conversation_id IS NULL OR _phone IS NULL OR _phone = '' THEN
    RETURN 0;
  END IF;

  SELECT COUNT(*) INTO _existing
    FROM public.k2cob_messages
   WHERE conversation_id = _conversation_id
     AND imported_from IS NOT NULL;

  IF _existing > 0 THEN
    RETURN 0;
  END IF;

  WITH src AS (
    SELECT
      m.id,
      m.content,
      m.role,
      m.created_at,
      m.wa_message_id,
      m.status,
      m.delivered_at,
      m.read_at
    FROM public.whatsapp_messages m
    JOIN public.whatsapp_conversations c ON c.id = m.conversation_id
    WHERE c.phone = _phone
      AND m.created_at >= _cutoff
      AND COALESCE(m.content, '') <> ''
    ORDER BY m.created_at ASC
  ),
  ins AS (
    INSERT INTO public.k2cob_messages (
      conversation_id, direction, body, created_at,
      wa_message_id, wa_status, imported_from, imported_at, original_created_at
    )
    SELECT
      _conversation_id,
      CASE WHEN s.role = 'user' THEN 'inbound' ELSE 'outbound' END,
      s.content,
      s.created_at,
      s.wa_message_id,
      s.status,
      _origin,
      now(),
      s.created_at
    FROM src s
    RETURNING 1
  )
  SELECT COUNT(*) INTO _inserted FROM ins;

  RETURN _inserted;
END;
$$;

GRANT EXECUTE ON FUNCTION public.k2cob_import_history(uuid, text, text, integer) TO authenticated, service_role;
