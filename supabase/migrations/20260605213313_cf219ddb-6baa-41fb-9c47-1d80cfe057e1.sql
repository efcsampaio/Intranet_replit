
CREATE POLICY "k2cob agents upload attachments"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'k2cob-attachments'
  AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'cobranca'))
);

CREATE POLICY "k2cob agents read attachments"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'k2cob-attachments'
  AND (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'cobranca'))
);

CREATE POLICY "k2cob agents delete own attachments"
ON storage.objects FOR DELETE TO authenticated
USING (
  bucket_id = 'k2cob-attachments'
  AND owner = auth.uid()
);
