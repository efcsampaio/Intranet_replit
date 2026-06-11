
CREATE OR REPLACE FUNCTION public.k2cob_mark_read(_conversation_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  UPDATE public.k2cob_conversations
     SET unread_count = 0
   WHERE id = _conversation_id
     AND (
       assigned_to = _uid
       OR has_role(_uid, 'admin'::app_role)
       OR has_role(_uid, 'cobranca'::app_role)
       OR has_role(_uid, 'supervisor'::app_role)
     );
END;
$$;

REVOKE ALL ON FUNCTION public.k2cob_mark_read(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.k2cob_mark_read(uuid) TO authenticated;
