DROP POLICY IF EXISTS "k2cob_payment_checks_auth_read" ON public.k2cob_payment_checks;

CREATE POLICY "k2cob_payment_checks_read_restricted"
ON public.k2cob_payment_checks
FOR SELECT
TO authenticated
USING (
  public.has_role(auth.uid(), 'admin'::app_role)
  OR public.has_role(auth.uid(), 'cobranca'::app_role)
  OR public.has_role(auth.uid(), 'supervisor'::app_role)
);