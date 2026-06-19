REVOKE ALL ON FUNCTION public.is_k2talks_queue_member(text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_k2talks_queue_member(text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.is_k2talks_queue_member(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_k2talks_queue_member(text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.can_read_k2talks_lead(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_read_k2talks_lead(uuid, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.can_read_k2talks_lead(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_k2talks_lead(uuid, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.can_read_k2talks_churn(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_read_k2talks_churn(uuid, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.can_read_k2talks_churn(uuid, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_k2talks_churn(uuid, text, uuid) TO service_role;