DROP POLICY IF EXISTS "whatsapp-attachments operators read" ON storage.objects;
DROP POLICY IF EXISTS "whatsapp-attachments operators insert" ON storage.objects;

CREATE POLICY "whatsapp-attachments operators read"
ON storage.objects FOR SELECT
TO authenticated
USING (
  bucket_id = 'whatsapp-attachments'
  AND (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
    OR has_role(auth.uid(), 'cobranca'::app_role)
    OR has_role(auth.uid(), 'suporte'::app_role)
    OR has_role(auth.uid(), 'comercial'::app_role)
  )
);

CREATE POLICY "whatsapp-attachments operators insert"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'whatsapp-attachments'
  AND (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
    OR has_role(auth.uid(), 'cobranca'::app_role)
    OR has_role(auth.uid(), 'suporte'::app_role)
    OR has_role(auth.uid(), 'comercial'::app_role)
  )
);