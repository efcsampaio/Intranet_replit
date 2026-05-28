-- Fix announcements policies to use is_admin() instead of profiles.role
DROP POLICY IF EXISTS "Creator or admin can delete announcements" ON public.announcements;
CREATE POLICY "Creator or admin can delete announcements"
ON public.announcements
FOR DELETE
USING ((created_by = auth.uid()) OR public.is_admin(auth.uid()));

DROP POLICY IF EXISTS "Creator or admin can update announcements" ON public.announcements;
CREATE POLICY "Creator or admin can update announcements"
ON public.announcements
FOR UPDATE
USING ((created_by = auth.uid()) OR public.is_admin(auth.uid()));

-- Fix financeiro_projecoes policies to use has_role() instead of profiles.role
DROP POLICY IF EXISTS "Admin/financeiro can insert financeiro_projecoes" ON public.financeiro_projecoes;
CREATE POLICY "Admin/financeiro can insert financeiro_projecoes"
ON public.financeiro_projecoes
FOR INSERT
WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'financeiro'::app_role));

DROP POLICY IF EXISTS "Admin/financeiro can update financeiro_projecoes" ON public.financeiro_projecoes;
CREATE POLICY "Admin/financeiro can update financeiro_projecoes"
ON public.financeiro_projecoes
FOR UPDATE
USING (public.has_role(auth.uid(), 'admin'::app_role) OR public.has_role(auth.uid(), 'financeiro'::app_role));