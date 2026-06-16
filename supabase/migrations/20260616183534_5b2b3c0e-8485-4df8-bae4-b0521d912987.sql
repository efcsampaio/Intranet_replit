
-- Fix announcements: restrict DELETE/UPDATE policies to authenticated role
DROP POLICY IF EXISTS "Creator or admin can delete announcements" ON public.announcements;
DROP POLICY IF EXISTS "Creator or admin can update announcements" ON public.announcements;

CREATE POLICY "Creator or admin can delete announcements"
ON public.announcements
FOR DELETE
TO authenticated
USING ((created_by = auth.uid()) OR is_admin(auth.uid()));

CREATE POLICY "Creator or admin can update announcements"
ON public.announcements
FOR UPDATE
TO authenticated
USING ((created_by = auth.uid()) OR is_admin(auth.uid()))
WITH CHECK ((created_by = auth.uid()) OR is_admin(auth.uid()));

-- Add DELETE/UPDATE storage policies for whatsapp-attachments
CREATE POLICY "whatsapp-attachments operators update"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'whatsapp-attachments'
  AND (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
    OR auth.uid() = owner
  )
)
WITH CHECK (
  bucket_id = 'whatsapp-attachments'
  AND (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
    OR auth.uid() = owner
  )
);

CREATE POLICY "whatsapp-attachments operators delete"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'whatsapp-attachments'
  AND (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
    OR auth.uid() = owner
  )
);
