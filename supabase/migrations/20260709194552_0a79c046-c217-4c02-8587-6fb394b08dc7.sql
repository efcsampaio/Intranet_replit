
-- Reabrir os 20 leads do Piloto Jardim Silvina marcados como lost/hold_meta_review_12h_sp
UPDATE public.atlas_campaign_leads
   SET status = 'pending',
       current_stage = 'selecionado',
       fail_reason = NULL,
       updated_at = now()
 WHERE campaign_id = '2ad512cb-6c5a-4d9d-91ba-d62d72ab422c'
   AND fail_reason = 'hold_meta_review_12h_sp';

-- Reabrir a campanha para permitir o dispatch do lote restante
UPDATE public.atlas_campaigns
   SET status = 'running',
       pilot_finished_at = NULL,
       auto_pause_reason = NULL,
       updated_at = now()
 WHERE id = '2ad512cb-6c5a-4d9d-91ba-d62d72ab422c';

INSERT INTO public.atlas_campaign_events (campaign_id, event_type, payload)
VALUES ('2ad512cb-6c5a-4d9d-91ba-d62d72ab422c', 'pilot_resumed',
        jsonb_build_object('reason', 'reabrir_20_leads_hold_meta_review', 'reopened', 20));
