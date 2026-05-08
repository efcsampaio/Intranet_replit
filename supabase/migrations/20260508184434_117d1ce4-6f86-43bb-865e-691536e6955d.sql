ALTER TABLE public.churn_campaigns REPLICA IDENTITY FULL;
ALTER PUBLICATION supabase_realtime ADD TABLE public.churn_campaigns;