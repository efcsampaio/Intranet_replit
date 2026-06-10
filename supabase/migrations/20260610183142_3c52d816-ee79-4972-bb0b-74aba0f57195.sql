
-- bot-audio: SELECT for admin & cobranca
CREATE POLICY "bot-audio: admins and cobranca can read"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'bot-audio' AND (
    public.has_role(auth.uid(), 'admin') OR
    public.has_role(auth.uid(), 'cobranca')
  )
);

-- bot-marketing: SELECT for admin & comercial
CREATE POLICY "bot-marketing: admins and comercial can read"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'bot-marketing' AND (
    public.has_role(auth.uid(), 'admin') OR
    public.has_role(auth.uid(), 'comercial')
  )
);

-- kmz-imports: SELECT for admin (consistent regardless of bucket public flag)
CREATE POLICY "kmz-imports: admins can read"
ON storage.objects FOR SELECT TO authenticated
USING (
  bucket_id = 'kmz-imports' AND public.has_role(auth.uid(), 'admin')
);
