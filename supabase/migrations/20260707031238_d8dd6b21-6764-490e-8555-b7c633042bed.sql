
-- atlas_actions UPDATE: admin/supervisor OR assignee
DROP POLICY IF EXISTS "atlas_actions_update_auth" ON public.atlas_actions;
CREATE POLICY "atlas_actions_update_scoped" ON public.atlas_actions
  FOR UPDATE TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
    OR assigned_to = auth.uid()
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
    OR assigned_to = auth.uid()
  );

-- atlas_insights UPDATE: admin/supervisor only
DROP POLICY IF EXISTS "atlas_insights_update_auth" ON public.atlas_insights;
CREATE POLICY "atlas_insights_update_scoped" ON public.atlas_insights
  FOR UPDATE TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
  );

-- atlas_campaigns SELECT: admin/supervisor/comercial
DROP POLICY IF EXISTS "authenticated read campaigns" ON public.atlas_campaigns;
CREATE POLICY "atlas_campaigns_read_scoped" ON public.atlas_campaigns
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
    OR public.has_role(auth.uid(), 'comercial'::app_role)
    OR assigned_to = auth.uid()
    OR created_by = auth.uid()
  );

-- atlas_campaign_leads SELECT: admin/supervisor/comercial OR assignee
DROP POLICY IF EXISTS "authenticated read campaign_leads" ON public.atlas_campaign_leads;
CREATE POLICY "atlas_campaign_leads_read_scoped" ON public.atlas_campaign_leads
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
    OR public.has_role(auth.uid(), 'comercial'::app_role)
    OR assigned_to = auth.uid()
  );

-- atlas_campaign_events SELECT: admin/supervisor/comercial
DROP POLICY IF EXISTS "authenticated read campaign_events" ON public.atlas_campaign_events;
CREATE POLICY "atlas_campaign_events_read_scoped" ON public.atlas_campaign_events
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
    OR public.has_role(auth.uid(), 'comercial'::app_role)
  );

-- atlas_nap_eligibility: restringe INSERT/UPDATE a admin (service_role bypassa RLS para jobs)
DROP POLICY IF EXISTS "Atlas users can upsert eligibility" ON public.atlas_nap_eligibility;
DROP POLICY IF EXISTS "Atlas users can update eligibility" ON public.atlas_nap_eligibility;
CREATE POLICY "atlas_nap_eligibility_admin_insert" ON public.atlas_nap_eligibility
  FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "atlas_nap_eligibility_admin_update" ON public.atlas_nap_eligibility
  FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

-- k2cob_auto_dispatch_config SELECT: admin/cobranca/supervisor
DROP POLICY IF EXISTS "k2cob_auto_dispatch_config read auth" ON public.k2cob_auto_dispatch_config;
CREATE POLICY "k2cob_auto_dispatch_config_read_scoped" ON public.k2cob_auto_dispatch_config
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'cobranca'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
  );

-- k2cob_unlock_events SELECT: admin/cobranca/supervisor
DROP POLICY IF EXISTS "unlock_events_read_authenticated" ON public.k2cob_unlock_events;
CREATE POLICY "k2cob_unlock_events_read_scoped" ON public.k2cob_unlock_events
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'cobranca'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
  );
