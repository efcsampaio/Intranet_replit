CREATE POLICY "Admins can read datastone enriched"
ON public.datastone_person_enriched
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'admin'::public.app_role));