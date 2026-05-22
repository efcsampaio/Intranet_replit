CREATE POLICY "Authenticated can read caixas_nap"
ON public.caixas_nap
FOR SELECT
TO authenticated
USING (true);