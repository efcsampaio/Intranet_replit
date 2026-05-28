-- Enable Realtime Authorization on the messages relation
ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;

-- Only admins may join the private churn campaigns realtime topic
DROP POLICY IF EXISTS "Admins can access churn realtime topic" ON realtime.messages;
CREATE POLICY "Admins can access churn realtime topic"
ON realtime.messages
FOR SELECT
TO authenticated
USING (
  realtime.topic() = 'churn_campaigns_admin_rt'
  AND public.is_admin(auth.uid())
);