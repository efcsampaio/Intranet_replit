UPDATE public.churn_campaigns
SET status_winback='acionado'
WHERE status_winback IN ('sem_interesse','respondeu','interesse')
  AND conversation_id IS NOT NULL
  AND handoff_sent_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.whatsapp_messages wm
    WHERE wm.conversation_id = churn_campaigns.conversation_id
      AND wm.role='user'
  );