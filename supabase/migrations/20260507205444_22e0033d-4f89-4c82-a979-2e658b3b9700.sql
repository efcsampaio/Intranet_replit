
ALTER TABLE public.whatsapp_settings
  ADD COLUMN IF NOT EXISTS outreach_template_default text NOT NULL DEFAULT 'elis_posso_te_apresentar',
  ADD COLUMN IF NOT EXISTS outreach_template_speedtest text NOT NULL DEFAULT '_vi_que_seu_teste_indicou',
  ADD COLUMN IF NOT EXISTS winback_template text NOT NULL DEFAULT 'aqui__a_elis_da_k2_network',
  ADD COLUMN IF NOT EXISTS template_language text NOT NULL DEFAULT 'pt_BR';
