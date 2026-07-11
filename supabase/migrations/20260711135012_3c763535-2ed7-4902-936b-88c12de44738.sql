DO $$
DECLARE
  v_campaign_id uuid := '9c3744f7-194e-4d96-a6ea-7c25438a6988';
  v_removed integer := 0;
  v_reset integer := 0;
  v_deleted_events integer := 0;
BEGIN
  CREATE TEMP TABLE tmp_kommo_excluded_leads ON COMMIT DROP AS
  WITH lead_norm AS (
    SELECT
      l.id,
      regexp_replace(coalesce(l.whatsapp, l.phone, ''), '\D', '', 'g') AS phone_digits
    FROM public.atlas_campaign_leads l
    WHERE l.campaign_id = v_campaign_id
  ), lead_variants AS (
    SELECT
      ln.id,
      ln.phone_digits,
      ARRAY[
        ln.phone_digits,
        regexp_replace(ln.phone_digits, '^55', ''),
        '55' || regexp_replace(ln.phone_digits, '^55', '')
      ] AS variants
    FROM lead_norm ln
    WHERE ln.phone_digits <> ''
  )
  SELECT
    lv.id,
    CASE
      WHEN EXISTS (
        SELECT 1
        FROM public.installation_contacts ic
        WHERE regexp_replace(coalesce(ic.phone, ''), '\D', '', 'g') = ANY(lv.variants)
      ) THEN 'existing_client'
      ELSE 'active_conversation'
    END AS reason
  FROM lead_variants lv
  WHERE EXISTS (
    SELECT 1
    FROM public.installation_contacts ic
    WHERE regexp_replace(coalesce(ic.phone, ''), '\D', '', 'g') = ANY(lv.variants)
  )
  OR EXISTS (
    SELECT 1
    FROM public.whatsapp_conversations wc
    WHERE regexp_replace(coalesce(wc.phone, ''), '\D', '', 'g') = ANY(lv.variants)
      AND (
        wc.human_handoff IS TRUE
        OR lower(coalesce(wc.status, '')) NOT IN ('closed', 'encerrada', 'encerrado', 'finalizada', 'finalizado', 'finished', 'resolved', 'resolvida', 'resolvido')
      )
  );

  UPDATE public.atlas_campaign_leads l
  SET
    status = 'lost',
    current_stage = 'perdido',
    fail_reason = CASE e.reason
      WHEN 'existing_client' THEN 'removed_existing_client_or_active_conversation'
      ELSE 'removed_active_conversation'
    END,
    updated_at = now()
  FROM tmp_kommo_excluded_leads e
  WHERE l.id = e.id;
  GET DIAGNOSTICS v_removed = ROW_COUNT;

  UPDATE public.atlas_campaign_leads l
  SET
    status = 'pending',
    current_stage = 'selecionado',
    attempts = 0,
    last_interaction_at = NULL,
    fail_reason = NULL,
    updated_at = now()
  WHERE l.campaign_id = v_campaign_id
    AND NOT EXISTS (SELECT 1 FROM tmp_kommo_excluded_leads e WHERE e.id = l.id);
  GET DIAGNOSTICS v_reset = ROW_COUNT;

  DELETE FROM public.atlas_campaign_events e
  WHERE e.campaign_id = v_campaign_id
    AND (
      (e.event_type = 'pilot_sent' AND coalesce(e.payload->>'simulated', 'false') = 'true')
      OR e.event_type = 'pilot_finished'
    );
  GET DIAGNOSTICS v_deleted_events = ROW_COUNT;

  UPDATE public.atlas_campaigns
  SET
    status = 'ready',
    dry_run = false,
    pilot_confirmed_at = coalesce(pilot_confirmed_at, now()),
    pilot_started_at = NULL,
    pilot_finished_at = NULL,
    finished_at = NULL,
    last_batch_at = NULL,
    auto_pause_reason = NULL,
    paused_at = NULL,
    updated_at = now()
  WHERE id = v_campaign_id;

  INSERT INTO public.atlas_campaign_events (campaign_id, event_type, payload)
  VALUES (
    v_campaign_id,
    'pilot_list_revalidated',
    jsonb_build_object(
      'removed_leads', v_removed,
      'returned_to_opportunities', v_reset,
      'deleted_simulated_events', v_deleted_events,
      'rules', jsonb_build_array('existing_client_phone', 'active_whatsapp_conversation')
    )
  );
END $$;