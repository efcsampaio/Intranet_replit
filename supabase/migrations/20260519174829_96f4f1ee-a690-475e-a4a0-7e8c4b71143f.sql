
-- Function to identify NAP monitor editors by email
CREATE OR REPLACE FUNCTION public.can_edit_nap_capacity(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = _user_id
      AND lower(email) IN ('edson@k2network.com.br', 'bruno@k2network.com.br')
  );
$$;

-- Allow NAP editors to insert / update caixas_nap (capacity edits)
CREATE POLICY "NAP editors can insert caixas_nap"
ON public.caixas_nap
FOR INSERT
TO authenticated
WITH CHECK (public.can_edit_nap_capacity(auth.uid()));

CREATE POLICY "NAP editors can update caixas_nap"
ON public.caixas_nap
FOR UPDATE
TO authenticated
USING (public.can_edit_nap_capacity(auth.uid()))
WITH CHECK (public.can_edit_nap_capacity(auth.uid()));

CREATE POLICY "NAP editors can read caixas_nap"
ON public.caixas_nap
FOR SELECT
TO authenticated
USING (public.can_edit_nap_capacity(auth.uid()));
