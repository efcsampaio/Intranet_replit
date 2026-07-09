UPDATE public.atlas_campaigns
SET
  status = 'paused',
  paused_at = now(),
  auto_pause_reason = 'pausado_para_corrigir_templates_meta_b_d',
  updated_at = now()
WHERE id = '2ad512cb-6c5a-4d9d-91ba-d62d72ab422c';