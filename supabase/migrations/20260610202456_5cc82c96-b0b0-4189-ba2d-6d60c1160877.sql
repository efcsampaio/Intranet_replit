
ALTER TABLE public.whatsapp_conversations
  ADD COLUMN IF NOT EXISTS queue_key text;

CREATE INDEX IF NOT EXISTS idx_whatsapp_conversations_queue_key
  ON public.whatsapp_conversations(queue_key)
  WHERE queue_key IS NOT NULL;

-- Agenda queue agents can read/update conversations tagged for the agenda queue
DROP POLICY IF EXISTS "Queue agents read tagged conversations" ON public.whatsapp_conversations;
CREATE POLICY "Queue agents read tagged conversations"
  ON public.whatsapp_conversations
  FOR SELECT
  TO authenticated
  USING (
    queue_key IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.k2talks_queue_agents qa
      WHERE qa.queue_key = whatsapp_conversations.queue_key
        AND qa.user_id = auth.uid()
        AND qa.active = true
    )
  );

DROP POLICY IF EXISTS "Queue agents update tagged conversations" ON public.whatsapp_conversations;
CREATE POLICY "Queue agents update tagged conversations"
  ON public.whatsapp_conversations
  FOR UPDATE
  TO authenticated
  USING (
    queue_key IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.k2talks_queue_agents qa
      WHERE qa.queue_key = whatsapp_conversations.queue_key
        AND qa.user_id = auth.uid()
        AND qa.active = true
    )
  )
  WITH CHECK (true);

DROP POLICY IF EXISTS "Queue agents read tagged messages" ON public.whatsapp_messages;
CREATE POLICY "Queue agents read tagged messages"
  ON public.whatsapp_messages
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.whatsapp_conversations c
      JOIN public.k2talks_queue_agents qa
        ON qa.queue_key = c.queue_key
       AND qa.user_id = auth.uid()
       AND qa.active = true
      WHERE c.id = whatsapp_messages.conversation_id
        AND c.queue_key IS NOT NULL
    )
  );
