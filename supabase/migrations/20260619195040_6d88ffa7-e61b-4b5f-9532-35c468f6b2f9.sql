ALTER TABLE public.retencao_final_alvo
  ADD COLUMN IF NOT EXISTS cpf_cnpj text,
  ADD COLUMN IF NOT EXISTS fallback_phones text[] DEFAULT '{}'::text[];

CREATE INDEX IF NOT EXISTS idx_retencao_final_alvo_cpf ON public.retencao_final_alvo(cpf_cnpj);