CREATE OR REPLACE FUNCTION public.k2talks_list_whatsapp_conversations(_queue_keys text[], _limit integer DEFAULT 500)
RETURNS TABLE (
  id uuid,
  phone text,
  status text,
  last_message_at timestamptz,
  assigned_to uuid,
  assigned_at timestamptz,
  queue_key text,
  human_handoff boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    wc.id,
    wc.phone,
    wc.status,
    wc.last_message_at,
    wc.assigned_to,
    wc.assigned_at,
    wc.queue_key,
    wc.human_handoff
  FROM public.whatsapp_conversations wc
  WHERE wc.queue_key = ANY(_queue_keys)
    AND wc.status IN ('open', 'handoff', 'pending', 'waiting')
    AND (
      public.has_role(auth.uid(), 'admin'::public.app_role)
      OR public.has_role(auth.uid(), 'supervisor'::public.app_role)
      OR EXISTS (
        SELECT 1
        FROM public.k2talks_queue_agents qa
        WHERE qa.queue_key = wc.queue_key
          AND qa.user_id = auth.uid()
          AND qa.active = true
      )
    )
  ORDER BY wc.last_message_at DESC NULLS LAST
  LIMIT LEAST(GREATEST(COALESCE(_limit, 500), 1), 1000);
$$;

REVOKE ALL ON FUNCTION public.k2talks_list_whatsapp_conversations(text[], integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.k2talks_list_whatsapp_conversations(text[], integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.k2talks_list_whatsapp_conversations(text[], integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.k2talks_list_whatsapp_conversations(text[], integer) TO service_role;