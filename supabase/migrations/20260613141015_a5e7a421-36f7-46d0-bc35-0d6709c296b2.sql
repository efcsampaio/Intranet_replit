
-- 1) Restrict broad profile visibility (hide email, ixc_funcionario_id, extra_permissions)
DROP POLICY IF EXISTS "Authenticated can view profiles" ON public.profiles;

-- Safe public projection of profile fields used across the app for name/avatar/role lookups.
-- View is security definer (security_invoker = off) so cross-user name resolution still works,
-- but it exposes ONLY non-sensitive columns. Sensitive columns (email, ixc_funcionario_id,
-- extra_permissions, must_change_password) remain readable only via the base table,
-- which is now restricted to the owner and admins by RLS.
CREATE OR REPLACE VIEW public.profiles_public
WITH (security_invoker = false) AS
SELECT user_id, name, avatar_url, department, team_id, is_leader, role
FROM public.profiles;

GRANT SELECT ON public.profiles_public TO authenticated;

-- 2) Realtime channel policies for whatsapp_conversations / whatsapp_messages.
-- Mirrors the RLS on the base tables: admin, supervisor, NOC, and queue agents with active assignment.
CREATE POLICY "WhatsApp realtime read for whatsapp_conversations"
ON realtime.messages
FOR SELECT
TO authenticated
USING (
  realtime.topic() = 'whatsapp_conversations'
  AND (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'supervisor'::public.app_role)
    OR public.has_role(auth.uid(), 'noc'::public.app_role)
    OR EXISTS (
      SELECT 1 FROM public.k2talks_queue_agents qa
      WHERE qa.user_id = auth.uid() AND qa.active = true
    )
  )
);

CREATE POLICY "WhatsApp realtime read for whatsapp_messages"
ON realtime.messages
FOR SELECT
TO authenticated
USING (
  realtime.topic() = 'whatsapp_messages'
  AND (
    public.has_role(auth.uid(), 'admin'::public.app_role)
    OR public.has_role(auth.uid(), 'supervisor'::public.app_role)
    OR public.has_role(auth.uid(), 'noc'::public.app_role)
    OR EXISTS (
      SELECT 1 FROM public.k2talks_queue_agents qa
      WHERE qa.user_id = auth.uid() AND qa.active = true
    )
  )
);
