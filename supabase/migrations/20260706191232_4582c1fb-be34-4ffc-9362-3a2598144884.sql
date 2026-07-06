
ALTER TABLE public.lembrete_vencimento_alvo
  ADD COLUMN IF NOT EXISTS pix_pago_confirmed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_lembrete_alvo_pix_pago
  ON public.lembrete_vencimento_alvo(pix_pago_confirmed_at)
  WHERE pix_pago_confirmed_at IS NOT NULL;
