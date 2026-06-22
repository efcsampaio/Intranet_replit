CREATE POLICY "K2Cob queue members can view conversations"
ON public.k2cob_conversations
FOR SELECT
TO authenticated
USING (public.is_k2talks_queue_member('k2cob', auth.uid()));

CREATE POLICY "K2Cob queue members can view messages"
ON public.k2cob_messages
FOR SELECT
TO authenticated
USING (public.is_k2talks_queue_member('k2cob', auth.uid()));