
-- k2cob_conversations: incluir supervisor
DROP POLICY IF EXISTS "Cobranca/admin manage conversations" ON public.k2cob_conversations;
CREATE POLICY "Cobranca/admin/supervisor manage conversations"
  ON public.k2cob_conversations FOR ALL TO authenticated
  USING (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'cobranca'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
  )
  WITH CHECK (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'cobranca'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
  );

-- k2cob_messages
DROP POLICY IF EXISTS "Cobranca/admin manage messages" ON public.k2cob_messages;
CREATE POLICY "Cobranca/admin/supervisor manage messages"
  ON public.k2cob_messages FOR ALL TO authenticated
  USING (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'cobranca'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
  )
  WITH CHECK (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'cobranca'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
  );

-- k2cob_agent_presence (SELECT)
DROP POLICY IF EXISTS "Cobranca/admin read presence" ON public.k2cob_agent_presence;
CREATE POLICY "Cobranca/admin/supervisor read presence"
  ON public.k2cob_agent_presence FOR SELECT TO authenticated
  USING (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'cobranca'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
  );

-- k2cob_conversation_events (SELECT + INSERT)
DROP POLICY IF EXISTS "Cobranca/admin read events" ON public.k2cob_conversation_events;
CREATE POLICY "Cobranca/admin/supervisor read events"
  ON public.k2cob_conversation_events FOR SELECT TO authenticated
  USING (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'cobranca'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
  );

DROP POLICY IF EXISTS "Cobranca/admin insert events" ON public.k2cob_conversation_events;
CREATE POLICY "Cobranca/admin/supervisor insert events"
  ON public.k2cob_conversation_events FOR INSERT TO authenticated
  WITH CHECK (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'cobranca'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
  );

-- k2cob_assignment_state (SELECT)
DROP POLICY IF EXISTS "Cobranca/admin read rr state" ON public.k2cob_assignment_state;
CREATE POLICY "Cobranca/admin/supervisor read rr state"
  ON public.k2cob_assignment_state FOR SELECT TO authenticated
  USING (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'cobranca'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
  );
