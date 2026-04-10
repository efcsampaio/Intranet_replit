
DROP POLICY IF EXISTS "Authenticated users can insert announcements" ON public.announcements;

CREATE POLICY "Authenticated users can insert announcements"
ON public.announcements
FOR INSERT
TO authenticated
WITH CHECK (created_by = auth.uid());
