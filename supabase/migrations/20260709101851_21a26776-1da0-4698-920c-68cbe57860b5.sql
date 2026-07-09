DO $$
DECLARE
  v_campaign_id uuid := '2ad512cb-6c5a-4d9d-91ba-d62d72ab422c';
  v_templates uuid[] := ARRAY[
    '08ea5bda-bccd-460b-9101-4260ca07ab8e'::uuid,
    '293836ad-18fd-4bda-bc42-c8c57cbff160'::uuid,
    'a75ae60e-6e4e-4a0b-8361-fc405d1a2c01'::uuid,
    '163ff6d0-3aee-4353-b4d2-f380965a737b'::uuid,
    '8c5938e0-cd08-49cd-90ea-087576d9e576'::uuid
  ];
  v_tpl uuid;
  v_needed int;
  v_added int;
  v_total int;
BEGIN
  UPDATE public.atlas_campaigns
  SET
    status = 'ready',
    dry_run = false,
    pilot_mode = true,
    pilot_confirmed_at = COALESCE(pilot_confirmed_at, now()),
    batch_size = 100,
    batch_interval_minutes = 10,
    max_leads = 100,
    pilot_finished_at = NULL,
    finished_at = NULL,
    last_batch_at = NULL,
    updated_at = now(),
    metrics_cache = COALESCE(metrics_cache, '{}'::jsonb) || jsonb_build_object('leads_planejados', 100, 'templates_planejados', 5, 'cap_por_template', 20)
  WHERE id = v_campaign_id;

  FOREACH v_tpl IN ARRAY v_templates LOOP
    SELECT GREATEST(0, 20 - COUNT(*))
      INTO v_needed
    FROM public.atlas_campaign_leads
    WHERE campaign_id = v_campaign_id
      AND template_id = v_tpl;

    IF v_needed > 0 THEN
      WITH existing_phones AS (
        SELECT CASE
          WHEN length(regexp_replace(COALESCE(whatsapp, phone, ''), '\\D', '', 'g')) IN (10, 11)
            THEN '55' || regexp_replace(COALESCE(whatsapp, phone, ''), '\\D', '', 'g')
          ELSE regexp_replace(COALESCE(whatsapp, phone, ''), '\\D', '', 'g')
        END AS phone_norm
        FROM public.atlas_campaign_leads
        WHERE campaign_id = v_campaign_id
      ), candidate_ranked AS (
        SELECT
          o.*,
          CASE
            WHEN length(regexp_replace(COALESCE(o.whatsapp, o.telefone, ''), '\\D', '', 'g')) IN (10, 11)
              THEN '55' || regexp_replace(COALESCE(o.whatsapp, o.telefone, ''), '\\D', '', 'g')
            ELSE regexp_replace(COALESCE(o.whatsapp, o.telefone, ''), '\\D', '', 'g')
          END AS phone_norm,
          row_number() OVER (
            PARTITION BY CASE
              WHEN length(regexp_replace(COALESCE(o.whatsapp, o.telefone, ''), '\\D', '', 'g')) IN (10, 11)
                THEN '55' || regexp_replace(COALESCE(o.whatsapp, o.telefone, ''), '\\D', '', 'g')
              ELSE regexp_replace(COALESCE(o.whatsapp, o.telefone, ''), '\\D', '', 'g')
            END
            ORDER BY o.score DESC NULLS LAST, o.id
          ) AS rn
        FROM public.atlas_opportunities o
        WHERE (o.bairro ILIKE '%Jardim Silvina%' OR o.logradouro ILIKE '%SILVINA%')
          AND COALESCE(o.whatsapp, o.telefone) IS NOT NULL
      ), chosen AS (
        SELECT c.*
        FROM candidate_ranked c
        WHERE c.rn = 1
          AND c.phone_norm <> ''
          AND NOT EXISTS (SELECT 1 FROM existing_phones e WHERE e.phone_norm = c.phone_norm)
        ORDER BY c.score DESC NULLS LAST, c.id
        LIMIT v_needed
      ), inserted AS (
        INSERT INTO public.atlas_campaign_leads (
          campaign_id,
          address_key,
          lead_ref,
          phone,
          whatsapp,
          current_stage,
          status,
          template_id
        )
        SELECT
          v_campaign_id,
          concat_ws('|', regexp_replace(COALESCE(cep, ''), '\\D', '', 'g'), upper(COALESCE(logradouro, '')), COALESCE(numero, '')),
          jsonb_build_object(
            'opportunity_id', id,
            'cpf', cpf,
            'nome', nome,
            'idade', idade,
            'logradouro', logradouro,
            'numero', numero,
            'bairro', bairro,
            'cidade', cidade,
            'cep', cep,
            'score', score,
            'confidence', confidence,
            'nap_id', nap_id
          ),
          phone_norm,
          phone_norm,
          'selecionado',
          'pending',
          v_tpl
        FROM chosen
        RETURNING id
      )
      SELECT COUNT(*) INTO v_added FROM inserted;

      INSERT INTO public.atlas_campaign_events (campaign_id, event_type, payload)
      VALUES (v_campaign_id, 'pilot_leads_completed', jsonb_build_object('template_id', v_tpl, 'requested', v_needed, 'inserted', COALESCE(v_added, 0)));
    END IF;
  END LOOP;

  SELECT COUNT(*) INTO v_total
  FROM public.atlas_campaign_leads
  WHERE campaign_id = v_campaign_id;

  UPDATE public.atlas_campaigns
  SET metrics_cache = COALESCE(metrics_cache, '{}'::jsonb) || jsonb_build_object('leads_selecionados', v_total)
  WHERE id = v_campaign_id;

  INSERT INTO public.dispatch_calendar_schedule (
    campaign_key,
    scheduled_date,
    cap,
    window_start,
    window_end,
    status,
    auto_generated,
    notes
  ) VALUES (
    'atlas_piloto',
    CURRENT_DATE,
    100,
    '09:00:00',
    '18:00:00',
    'planned',
    false,
    'Piloto Jardim Silvina — 100 disparos, 20 por template'
  )
  ON CONFLICT (campaign_key, scheduled_date)
  DO UPDATE SET
    cap = 100,
    window_start = '09:00:00',
    window_end = '18:00:00',
    status = 'planned',
    notes = 'Piloto Jardim Silvina — 100 disparos, 20 por template',
    updated_at = now();
END $$;