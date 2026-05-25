
-- 1) Forçar security_invoker nas views públicas (corrige Security Definer View)
ALTER VIEW public.nap_coords SET (security_invoker = true);
ALTER VIEW public.nap_ocupacao SET (security_invoker = true);

-- 2) Restringir listagem dos buckets públicos a usuários autenticados.
-- Arquivos continuam acessíveis via URL pública (CDN), só impede enumerar via .list().
DROP POLICY IF EXISTS "Public read kmz-imports" ON storage.objects;
CREATE POLICY "Authenticated list kmz-imports"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'kmz-imports');

DROP POLICY IF EXISTS "bot-audio public read" ON storage.objects;
CREATE POLICY "bot-audio authenticated list"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'bot-audio');

DROP POLICY IF EXISTS "bot-marketing public read" ON storage.objects;
CREATE POLICY "bot-marketing authenticated list"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'bot-marketing');
