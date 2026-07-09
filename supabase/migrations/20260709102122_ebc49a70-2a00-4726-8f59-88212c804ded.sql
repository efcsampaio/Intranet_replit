DO $$
DECLARE
  v_campaign_id uuid := '2ad512cb-6c5a-4d9d-91ba-d62d72ab422c';
BEGIN
  DELETE FROM public.atlas_campaign_events
  WHERE campaign_id = v_campaign_id
    AND event_type = 'pilot_failed'
    AND payload->>'template' = 'outreach_default'
    AND payload->>'error' ILIKE '%Template name does not exist%';

  UPDATE public.atlas_campaign_leads
  SET
    status = 'pending',
    current_stage = 'selecionado',
    fail_reason = NULL,
    attempts = 0,
    last_interaction_at = NULL,
    updated_at = now()
  WHERE campaign_id = v_campaign_id;

  UPDATE public.atlas_campaigns
  SET
    status = 'ready',
    dry_run = false,
    pilot_mode = true,
    pilot_confirmed_at = COALESCE(pilot_confirmed_at, now()),
    batch_size = 100,
    max_leads = 100,
    last_batch_at = NULL,
    pilot_finished_at = NULL,
    paused_at = NULL,
    auto_pause_reason = NULL,
    updated_at = now()
  WHERE id = v_campaign_id;

  UPDATE public.dispatch_calendar_schedule
  SET
    cap = 100,
    status = 'planned',
    notes = 'Piloto Jardim Silvina — 100 disparos, 20 por template',
    updated_at = now()
  WHERE campaign_key = 'atlas_piloto'
    AND scheduled_date = CURRENT_DATE;
END $$;