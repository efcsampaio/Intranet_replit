DO $$
DECLARE
  v_campaign_id uuid := '9c3744f7-194e-4d96-a6ea-7c25438a6988';
  v_reset_failed integer := 0;
BEGIN
  UPDATE public.atlas_campaign_leads
  SET
    current_stage = 'selecionado',
    fail_reason = NULL,
    updated_at = now()
  WHERE campaign_id = v_campaign_id
    AND status = 'pending'
    AND current_stage = 'falha';
  GET DIAGNOSTICS v_reset_failed = ROW_COUNT;

  UPDATE public.atlas_campaigns
  SET
    status = 'paused',
    paused_at = now(),
    auto_pause_reason = 'Revalidada: aguardando disparo manual após remoção de clientes/conversas ativas',
    updated_at = now()
  WHERE id = v_campaign_id;

  INSERT INTO public.atlas_campaign_events (campaign_id, event_type, payload)
  VALUES (
    v_campaign_id,
    'pilot_manual_hold_after_revalidation',
    jsonb_build_object('reset_failed_to_opportunities', v_reset_failed)
  );
END $$;