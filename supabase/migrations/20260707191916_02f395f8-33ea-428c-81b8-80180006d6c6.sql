
-- Atlas insights/actions/timeline: role-scoped SELECT
DROP POLICY IF EXISTS "atlas_insights_select_auth" ON public.atlas_insights;
CREATE POLICY "atlas_insights_select_scoped"
  ON public.atlas_insights
  FOR SELECT
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
    OR public.has_role(auth.uid(), 'comercial'::app_role)
  );

DROP POLICY IF EXISTS "atlas_actions_select_auth" ON public.atlas_actions;
CREATE POLICY "atlas_actions_select_scoped"
  ON public.atlas_actions
  FOR SELECT
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
    OR public.has_role(auth.uid(), 'comercial'::app_role)
    OR assigned_to = auth.uid()
  );

DROP POLICY IF EXISTS "atlas_timeline_select_auth" ON public.atlas_timeline_events;
CREATE POLICY "atlas_timeline_select_scoped"
  ON public.atlas_timeline_events
  FOR SELECT
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
    OR public.has_role(auth.uid(), 'comercial'::app_role)
  );

-- Dashboard histórico financeiro: role-scoped SELECT
DROP POLICY IF EXISTS "Authenticated can read historico cache" ON public.dashboard_historico_cache;
CREATE POLICY "Admin/financeiro/supervisor can read historico cache"
  ON public.dashboard_historico_cache
  FOR SELECT
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'financeiro'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
  );
