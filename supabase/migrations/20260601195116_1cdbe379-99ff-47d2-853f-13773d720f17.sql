-- Fix mutable search_path on k2cob bucket helpers
CREATE OR REPLACE FUNCTION public.k2cob_bucket_key(p_status text, p_dias integer)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path = public
AS $function$
  SELECT CASE
    WHEN p_status='bloqueio_auto' THEN
      CASE WHEN COALESCE(p_dias,0) > 60 THEN 'bloq_mais_60'
           WHEN p_dias >= 31 THEN 'bloq_31_60'
           WHEN p_dias >= 21 THEN 'bloq_21_30'
           WHEN p_dias >= 11 THEN 'bloq_11_20'
           ELSE 'bloq_ate_10' END
    WHEN p_status='em_atraso' THEN
      CASE WHEN COALESCE(p_dias,0) >= 7 THEN 'atr_7_10' ELSE 'atr_ate_7' END
    ELSE NULL
  END
$function$;

CREATE OR REPLACE FUNCTION public.k2cob_bucket_order(p_key text)
 RETURNS integer
 LANGUAGE sql
 IMMUTABLE
 SET search_path = public
AS $function$
  SELECT CASE p_key
    WHEN 'atr_ate_7'   THEN 1
    WHEN 'atr_7_10'    THEN 2
    WHEN 'bloq_ate_10' THEN 3
    WHEN 'bloq_11_20'  THEN 4
    WHEN 'bloq_21_30'  THEN 5
    WHEN 'bloq_31_60'  THEN 6
    WHEN 'bloq_mais_60' THEN 7
    ELSE 0 END
$function$;

-- Restrict Realtime channel subscriptions for K2Cob tables to cobranca/admin roles.
-- Without this, any authenticated user could subscribe to topics containing PII
-- (phone numbers, debt collection messages, agent presence).
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='realtime' AND tablename='messages' AND policyname='K2Cob realtime channels restricted to cobranca/admin') THEN
    DROP POLICY "K2Cob realtime channels restricted to cobranca/admin" ON realtime.messages;
  END IF;
END $$;

CREATE POLICY "K2Cob realtime channels restricted to cobranca/admin"
ON realtime.messages
FOR SELECT
TO authenticated
USING (
  (
    realtime.topic() LIKE 'k2cob_%'
    OR realtime.topic() LIKE '%k2cob_messages%'
    OR realtime.topic() LIKE '%k2cob_conversations%'
    OR realtime.topic() LIKE '%k2cob_agent_presence%'
  )
  AND (
    public.has_role(auth.uid(), 'cobranca'::app_role)
    OR public.is_admin(auth.uid())
  )
);