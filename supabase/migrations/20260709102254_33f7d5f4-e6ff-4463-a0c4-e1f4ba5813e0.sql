DO $$
DECLARE
  v_campaign_id uuid := '2ad512cb-6c5a-4d9d-91ba-d62d72ab422c';
BEGIN
  UPDATE public.atlas_campaign_leads l
  SET
    status = 'pending',
    current_stage = 'selecionado',
    fail_reason = NULL,
    attempts = GREATEST(COALESCE(l.attempts, 0) - 1, 0),
    updated_at = now()
  FROM public.atlas_campaign_events e
  WHERE l.id = e.campaign_lead_id
    AND l.campaign_id = v_campaign_id
    AND e.campaign_id = v_campaign_id
    AND e.event_type = 'pilot_failed'
    AND e.payload->>'error' ILIKE '%Number of parameters does not match%'
    AND NOT EXISTS (
      SELECT 1
      FROM public.atlas_campaign_events sent
      WHERE sent.campaign_lead_id = l.id
        AND sent.event_type = 'pilot_sent'
    );

  DELETE FROM public.atlas_campaign_events
  WHERE campaign_id = v_campaign_id
    AND event_type = 'pilot_failed'
    AND payload->>'error' ILIKE '%Number of parameters does not match%';

  UPDATE public.atlas_campaigns
  SET
    status = 'running',
    dry_run = false,
    pilot_mode = true,
    paused_at = NULL,
    auto_pause_reason = NULL,
    updated_at = now()
  WHERE id = v_campaign_id;
END $$;