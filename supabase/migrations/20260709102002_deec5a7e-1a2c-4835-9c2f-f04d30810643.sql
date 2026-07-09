DO $$
DECLARE
  v_campaign_id uuid := '2ad512cb-6c5a-4d9d-91ba-d62d72ab422c';
  v_tpl uuid;
  v_needed int;
  v_added int;
  v_total int;
  v_templates uuid[] := ARRAY[
    'a75ae60e-6e4e-4a0b-8361-fc405d1a2c01'::uuid,
    '163ff6d0-3aee-4353-b4d2-f380965a737b'::uuid,
    '8c5938e0-cd08-49cd-90ea-087576d9e576'::uuid
  ];
BEGIN
  FOREACH v_tpl IN ARRAY v_templates LOOP
    SELECT GREATEST(0, 20 - COUNT(*))
      INTO v_needed
    FROM public.atlas_campaign_leads
    WHERE campaign_id = v_campaign_id
      AND template_id = v_tpl;

    IF v_needed > 0 THEN
      WITH existing AS (
        SELECT
          lead_ref->>'cpf' AS cpf,
          CASE
            WHEN length(regexp_replace(COALESCE(whatsapp, phone, ''), '\\D', '', 'g')) IN (10, 11)
              THEN '55' || regexp_replace(COALESCE(whatsapp, phone, ''), '\\D', '', 'g')
            ELSE regexp_replace(COALESCE(whatsapp, phone, ''), '\\D', '', 'g')
          END AS phone_norm
        FROM public.atlas_campaign_leads
        WHERE campaign_id = v_campaign_id
      ), candidates AS (
        SELECT
          d.cpf,
          d.name,
          d.street,
          COALESCE(NULLIF(d.number, ''), 'SN') AS number,
          d.postal_code,
          CASE
            WHEN length(regexp_replace(COALESCE(d.whatsapp_ddd, '') || COALESCE(d.whatsapp_number, ''), '\\D', '', 'g')) IN (10, 11)
              THEN '55' || regexp_replace(COALESCE(d.whatsapp_ddd, '') || COALESCE(d.whatsapp_number, ''), '\\D', '', 'g')
            ELSE regexp_replace(COALESCE(d.whatsapp_ddd, '') || COALESCE(d.whatsapp_number, ''), '\\D', '', 'g')
          END AS phone_norm,
          row_number() OVER (
            PARTITION BY CASE
              WHEN length(regexp_replace(COALESCE(d.whatsapp_ddd, '') || COALESCE(d.whatsapp_number, ''), '\\D', '', 'g')) IN (10, 11)
                THEN '55' || regexp_replace(COALESCE(d.whatsapp_ddd, '') || COALESCE(d.whatsapp_number, ''), '\\D', '', 'g')
              ELSE regexp_replace(COALESCE(d.whatsapp_ddd, '') || COALESCE(d.whatsapp_number, ''), '\\D', '', 'g')
            END
            ORDER BY d.enriched_at DESC NULLS LAST, d.cpf
          ) AS rn
        FROM public.datastone_person_enriched d
        WHERE d.street ILIKE '%SILVINA%'
          AND d.whatsapp_ddd IS NOT NULL
          AND d.whatsapp_number IS NOT NULL
      ), chosen AS (
        SELECT c.*
        FROM candidates c
        WHERE c.rn = 1
          AND c.phone_norm <> ''
          AND NOT EXISTS (SELECT 1 FROM existing e WHERE e.phone_norm = c.phone_norm)
          AND NOT EXISTS (SELECT 1 FROM existing e WHERE e.cpf = c.cpf)
        ORDER BY c.street, c.number, c.cpf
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
          concat_ws('|', regexp_replace(COALESCE(postal_code, ''), '\\D', '', 'g'), upper(COALESCE(street, '')), COALESCE(number, 'SN')),
          jsonb_build_object(
            'cpf', cpf,
            'nome', name,
            'logradouro', street,
            'numero', number,
            'bairro', 'Jardim Silvina',
            'cidade', 'São Bernardo do Campo',
            'cep', postal_code,
            'score', 80,
            'confidence', 70,
            'origem', 'datastone_person_enriched'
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
      VALUES (v_campaign_id, 'pilot_leads_completed_from_cache', jsonb_build_object('template_id', v_tpl, 'requested', v_needed, 'inserted', COALESCE(v_added, 0)));
    END IF;
  END LOOP;

  SELECT COUNT(*) INTO v_total
  FROM public.atlas_campaign_leads
  WHERE campaign_id = v_campaign_id;

  UPDATE public.atlas_campaigns
  SET
    status = 'ready',
    dry_run = false,
    pilot_mode = true,
    pilot_confirmed_at = COALESCE(pilot_confirmed_at, now()),
    batch_size = 100,
    max_leads = 100,
    pilot_finished_at = NULL,
    last_batch_at = NULL,
    metrics_cache = COALESCE(metrics_cache, '{}'::jsonb) || jsonb_build_object('leads_selecionados', v_total, 'leads_planejados', 100, 'templates_planejados', 5, 'cap_por_template', 20),
    updated_at = now()
  WHERE id = v_campaign_id;
END $$;