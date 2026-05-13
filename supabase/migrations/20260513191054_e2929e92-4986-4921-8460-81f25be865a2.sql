DROP POLICY IF EXISTS "NOC can read installation_contacts" ON public.installation_contacts;
DROP POLICY IF EXISTS "NOC can update installation_contacts" ON public.installation_contacts;

CREATE POLICY "NOC can read installation_contacts"
ON public.installation_contacts
FOR SELECT
TO authenticated
USING (has_role(auth.uid(), 'noc'::app_role));

CREATE POLICY "NOC can update installation_contacts"
ON public.installation_contacts
FOR UPDATE
TO authenticated
USING (has_role(auth.uid(), 'noc'::app_role))
WITH CHECK (has_role(auth.uid(), 'noc'::app_role));