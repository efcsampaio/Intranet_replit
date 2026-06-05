UPDATE public.retencao_final_alvo
SET status='ready', enrichment_error=NULL, scheduled_send_at=NULL
WHERE status='failed' AND phone IS NOT NULL;