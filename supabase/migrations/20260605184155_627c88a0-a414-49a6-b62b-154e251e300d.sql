ALTER TABLE public.retencao_final_alvo DROP CONSTRAINT IF EXISTS retencao_final_status_chk;
ALTER TABLE public.retencao_final_alvo ADD CONSTRAINT retencao_final_status_chk
  CHECK (status IN ('pending_enrichment','ready','sent','responded','encaminhado','recuperado','perdido','cancelled','failed','blacklist'));

UPDATE public.retencao_final_alvo
SET status = 'encaminhado'
WHERE status = 'recuperado' AND outcome = 'handoff_k2cob';