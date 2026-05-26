
-- 1) Announcements: restrict SELECT to authenticated only
DROP POLICY IF EXISTS "Anyone can read announcements" ON public.announcements;
CREATE POLICY "Authenticated can read announcements"
ON public.announcements
FOR SELECT
TO authenticated
USING (true);

-- 2) bot-marketing storage bucket: restrict write/update/delete to admins only
DROP POLICY IF EXISTS "bot-marketing authenticated write" ON storage.objects;
DROP POLICY IF EXISTS "bot-marketing authenticated update" ON storage.objects;
DROP POLICY IF EXISTS "bot-marketing authenticated delete" ON storage.objects;

CREATE POLICY "bot-marketing admin write"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (bucket_id = 'bot-marketing' AND public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "bot-marketing admin update"
ON storage.objects
FOR UPDATE
TO authenticated
USING (bucket_id = 'bot-marketing' AND public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "bot-marketing admin delete"
ON storage.objects
FOR DELETE
TO authenticated
USING (bucket_id = 'bot-marketing' AND public.has_role(auth.uid(), 'admin'::public.app_role));
