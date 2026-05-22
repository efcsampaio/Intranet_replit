
-- whatsapp_conversations: leitura para NOC e Supervisor
CREATE POLICY "NOC can read conversations"
ON public.whatsapp_conversations FOR SELECT
TO authenticated
USING (has_role(auth.uid(), 'noc'::app_role));

CREATE POLICY "Supervisor can read conversations"
ON public.whatsapp_conversations FOR SELECT
TO authenticated
USING (has_role(auth.uid(), 'supervisor'::app_role));

-- whatsapp_messages: leitura para NOC e Supervisor
CREATE POLICY "NOC can read messages"
ON public.whatsapp_messages FOR SELECT
TO authenticated
USING (has_role(auth.uid(), 'noc'::app_role));

CREATE POLICY "Supervisor can read messages"
ON public.whatsapp_messages FOR SELECT
TO authenticated
USING (has_role(auth.uid(), 'supervisor'::app_role));

-- installation_contacts: leitura para Supervisor (NOC já tem)
CREATE POLICY "Supervisor can read installation_contacts"
ON public.installation_contacts FOR SELECT
TO authenticated
USING (has_role(auth.uid(), 'supervisor'::app_role));
