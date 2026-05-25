
-- Announcements: restrict INSERT to admins
DROP POLICY IF EXISTS "Authenticated users can insert announcements" ON public.announcements;
CREATE POLICY "Admins can insert announcements"
  ON public.announcements FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role) AND created_by = auth.uid());

-- Marketing materials: restrict writes to admins
DROP POLICY IF EXISTS "bot_marketing_materials write auth" ON public.bot_marketing_materials;
CREATE POLICY "bot_marketing_materials write admin"
  ON public.bot_marketing_materials FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::public.app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::public.app_role));

-- Dashboard cache: restrict writes to admin or financeiro
DROP POLICY IF EXISTS "Authenticated can insert historico cache" ON public.dashboard_historico_cache;
DROP POLICY IF EXISTS "Authenticated can update historico cache" ON public.dashboard_historico_cache;
CREATE POLICY "Admin or finance can insert historico cache"
  ON public.dashboard_historico_cache FOR INSERT TO authenticated
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'financeiro'::public.app_role)
  );
CREATE POLICY "Admin or finance can update historico cache"
  ON public.dashboard_historico_cache FOR UPDATE TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'financeiro'::public.app_role)
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'financeiro'::public.app_role)
  );

-- Profiles: prevent self role escalation
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (
    auth.uid() = user_id
    AND role = (SELECT p.role FROM public.profiles p WHERE p.user_id = auth.uid())
  );
