CREATE POLICY "Queue agents read leads from their queues"
ON public.leads
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.whatsapp_conversations wc
    JOIN public.k2talks_queue_agents qa ON qa.queue_key = wc.queue_key
    WHERE wc.lead_id = leads.id
      AND qa.user_id = auth.uid()
      AND qa.active = true
  )
);

CREATE POLICY "Queue agents read churn from their queues"
ON public.churn_campaigns
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.whatsapp_conversations wc
    JOIN public.k2talks_queue_agents qa ON qa.queue_key = wc.queue_key
    WHERE wc.id = churn_campaigns.conversation_id
      AND qa.user_id = auth.uid()
      AND qa.active = true
  )
  OR EXISTS (
    SELECT 1
    FROM public.whatsapp_conversations wc
    JOIN public.k2talks_queue_agents qa ON qa.queue_key = wc.queue_key
    WHERE wc.phone = churn_campaigns.phone
      AND qa.user_id = auth.uid()
      AND qa.active = true
  )
);