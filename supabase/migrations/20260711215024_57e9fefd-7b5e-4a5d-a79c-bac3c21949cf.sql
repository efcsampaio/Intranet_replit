
ALTER TABLE public.contratos_renovacao
  ADD COLUMN IF NOT EXISTS assinatura_reminder_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS assinatura_reminder_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS assinatura_recusada_at timestamptz,
  ADD COLUMN IF NOT EXISTS renovacao_cooldown_until timestamptz,
  ADD COLUMN IF NOT EXISTS plano_revertido_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_contratos_renov_assinatura_reminder
  ON public.contratos_renovacao (assinatura_reminder_sent_at)
  WHERE assinatura_reminder_sent_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_contratos_renov_cooldown
  ON public.contratos_renovacao (renovacao_cooldown_until)
  WHERE renovacao_cooldown_until IS NOT NULL;
