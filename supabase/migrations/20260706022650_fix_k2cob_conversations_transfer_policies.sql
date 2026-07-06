-- Restrict INSERT/UPDATE transfer policies to k2cob queue members only
DROP POLICY IF EXISTS "K2talks agents can insert k2cob conversations on transfer" ON public.k2cob_conversations;
DROP POLICY IF EXISTS "K2talks agents can update k2cob conversations on transfer" ON public.k2cob_conversations;

CREATE POLICY "K2talks agents can insert k2cob conversations on transfer"
ON public.k2cob_conversations
FOR INSERT
TO authenticated
WITH CHECK (public.is_k2talks_queue_member('k2cob', auth.uid()));

CREATE POLICY "K2talks agents can update k2cob conversations on transfer"
ON public.k2cob_conversations
FOR UPDATE
TO authenticated
USING (public.is_k2talks_queue_member('k2cob', auth.uid()))
WITH CHECK (public.is_k2talks_queue_member('k2cob', auth.uid()));
