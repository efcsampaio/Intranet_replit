-- Drop redundant service_role ALL policies (service_role bypasses RLS by default)
DROP POLICY IF EXISTS "Service role manages optout" ON public.crm_optout;
DROP POLICY IF EXISTS "Service role writes outbound log" ON public.crm_outbound_log;
DROP POLICY IF EXISTS "Service role manages queues" ON public.k2talks_queues;
DROP POLICY IF EXISTS "Service role manages personas" ON public.k2talks_personas;

-- Tighten WITH CHECK on whatsapp_conversations UPDATE policy to mirror USING expression
DROP POLICY IF EXISTS "Queue agents update tagged conversations" ON public.whatsapp_conversations;
CREATE POLICY "Queue agents update tagged conversations"
ON public.whatsapp_conversations
FOR UPDATE
TO authenticated
USING (
  queue_key IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.k2talks_queue_agents qa
    WHERE qa.queue_key = whatsapp_conversations.queue_key
      AND qa.user_id = auth.uid()
      AND qa.active = true
  )
)
WITH CHECK (
  queue_key IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.k2talks_queue_agents qa
    WHERE qa.queue_key = whatsapp_conversations.queue_key
      AND qa.user_id = auth.uid()
      AND qa.active = true
  )
);