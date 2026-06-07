CREATE POLICY "Supervisor and NOC can read clientes_ixc"
ON public.clientes_ixc
FOR SELECT
TO authenticated
USING (
  has_role(auth.uid(), 'supervisor'::app_role)
  OR has_role(auth.uid(), 'noc'::app_role)
);