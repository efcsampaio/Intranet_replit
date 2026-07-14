
DROP POLICY IF EXISTS "cache leitura publica" ON public.k2cob_inadimplencia_titulos_cache;
CREATE POLICY "cache leitura autenticada" ON public.k2cob_inadimplencia_titulos_cache
  FOR SELECT TO authenticated USING (true);
REVOKE SELECT ON public.k2cob_inadimplencia_titulos_cache FROM anon;

DROP POLICY IF EXISTS "leitura publica mes cache" ON public.k2cob_ixc_mes_cache;
CREATE POLICY "leitura autenticada mes cache" ON public.k2cob_ixc_mes_cache
  FOR SELECT TO authenticated USING (true);
REVOKE SELECT ON public.k2cob_ixc_mes_cache FROM anon;
