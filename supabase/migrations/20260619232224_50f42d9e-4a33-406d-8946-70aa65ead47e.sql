CREATE OR REPLACE FUNCTION public.is_k2talks_queue_member(_queue_key text, _user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.k2talks_queue_agents qa
    WHERE qa.queue_key = _queue_key
      AND qa.user_id = _user_id
      AND qa.active = true
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_k2talks_queue_member(text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.can_read_k2talks_lead(_lead_id uuid, _user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.whatsapp_conversations wc
    JOIN public.k2talks_queue_agents qa ON qa.queue_key = wc.queue_key
    WHERE wc.lead_id = _lead_id
      AND qa.user_id = _user_id
      AND qa.active = true
  );
$$;

GRANT EXECUTE ON FUNCTION public.can_read_k2talks_lead(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.can_read_k2talks_churn(_conversation_id uuid, _phone text, _user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.whatsapp_conversations wc
    JOIN public.k2talks_queue_agents qa ON qa.queue_key = wc.queue_key
    WHERE qa.user_id = _user_id
      AND qa.active = true
      AND (
        (_conversation_id IS NOT NULL AND wc.id = _conversation_id)
        OR (_phone IS NOT NULL AND wc.phone = _phone)
      )
  );
$$;

GRANT EXECUTE ON FUNCTION public.can_read_k2talks_churn(uuid, text, uuid) TO authenticated;

DROP POLICY IF EXISTS "Queue agents read tagged conversations" ON public.whatsapp_conversations;
CREATE POLICY "Queue agents read tagged conversations"
ON public.whatsapp_conversations
FOR SELECT
TO authenticated
USING (
  queue_key IS NOT NULL
  AND public.is_k2talks_queue_member(queue_key, auth.uid())
);

DROP POLICY IF EXISTS "Queue agents update tagged conversations" ON public.whatsapp_conversations;
CREATE POLICY "Queue agents update tagged conversations"
ON public.whatsapp_conversations
FOR UPDATE
TO authenticated
USING (
  queue_key IS NOT NULL
  AND public.is_k2talks_queue_member(queue_key, auth.uid())
)
WITH CHECK (
  queue_key IS NOT NULL
  AND public.is_k2talks_queue_member(queue_key, auth.uid())
);

DROP POLICY IF EXISTS "Queue agents read leads from their queues" ON public.leads;
CREATE POLICY "Queue agents read leads from their queues"
ON public.leads
FOR SELECT
TO authenticated
USING (public.can_read_k2talks_lead(id, auth.uid()));

DROP POLICY IF EXISTS "Queue agents read churn from their queues" ON public.churn_campaigns;
CREATE POLICY "Queue agents read churn from their queues"
ON public.churn_campaigns
FOR SELECT
TO authenticated
USING (public.can_read_k2talks_churn(conversation_id, phone, auth.uid()));

CREATE INDEX IF NOT EXISTS idx_k2talks_queue_agents_user_queue_active
ON public.k2talks_queue_agents (user_id, queue_key)
WHERE active = true;

CREATE INDEX IF NOT EXISTS idx_whatsapp_conversations_lead_queue
ON public.whatsapp_conversations (lead_id, queue_key)
WHERE lead_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_whatsapp_conversations_phone_queue
ON public.whatsapp_conversations (phone, queue_key)
WHERE queue_key IS NOT NULL;