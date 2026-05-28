-- Fix privilege escalation: prevent users from updating is_leader/team_id on their own profile
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;

CREATE POLICY "Users can update own profile"
ON public.profiles
FOR UPDATE
USING (auth.uid() = user_id)
WITH CHECK (
  auth.uid() = user_id
  AND role = (SELECT p.role FROM public.profiles p WHERE p.user_id = auth.uid())
  AND is_leader = (SELECT p.is_leader FROM public.profiles p WHERE p.user_id = auth.uid())
  AND team_id IS NOT DISTINCT FROM (SELECT p.team_id FROM public.profiles p WHERE p.user_id = auth.uid())
);

-- Add explicit realtime channel policies for announcements and nap_monitor_alarms (authenticated only)
CREATE POLICY "Authenticated can subscribe to announcements topic"
ON realtime.messages
FOR SELECT
TO authenticated
USING (realtime.topic() = 'announcements');

CREATE POLICY "Authenticated can subscribe to nap_monitor_alarms topic"
ON realtime.messages
FOR SELECT
TO authenticated
USING (realtime.topic() = 'nap_monitor_alarms');