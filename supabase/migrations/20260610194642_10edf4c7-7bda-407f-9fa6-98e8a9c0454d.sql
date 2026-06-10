
-- Allow admins to see inactive queues too
DROP POLICY IF EXISTS "Authenticated read queues" ON public.k2talks_queues;
CREATE POLICY "Read queues" ON public.k2talks_queues
  FOR SELECT TO authenticated
  USING (active = true OR public.has_role(auth.uid(), 'admin'));

-- Admin CRUD
CREATE POLICY "Admins insert queues" ON public.k2talks_queues
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins update queues" ON public.k2talks_queues
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Admins delete queues" ON public.k2talks_queues
  FOR DELETE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'));
