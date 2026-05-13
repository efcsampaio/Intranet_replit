DROP POLICY IF EXISTS "NOC can read installation_contacts" ON public.installation_contacts;
DROP POLICY IF EXISTS "NOC can update installation_contacts" ON public.installation_contacts;

CREATE POLICY "NOC can read installation_contacts"
ON public.installation_contacts
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = (auth.jwt() ->> 'sub')::uuid
      AND ur.role = 'noc'::app_role
  )
);

CREATE POLICY "NOC can update installation_contacts"
ON public.installation_contacts
FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = (auth.jwt() ->> 'sub')::uuid
      AND ur.role = 'noc'::app_role
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = (auth.jwt() ->> 'sub')::uuid
      AND ur.role = 'noc'::app_role
  )
);