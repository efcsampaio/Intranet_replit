ALTER TABLE public.k2cob_contratos_alvo
  ADD COLUMN IF NOT EXISTS pix_emv text,
  ADD COLUMN IF NOT EXISTS pix_valor text,
  ADD COLUMN IF NOT EXISTS pix_vencimento text,
  ADD COLUMN IF NOT EXISTS pix_titulo_id text,
  ADD COLUMN IF NOT EXISTS pix_cached_at timestamptz,
  ADD COLUMN IF NOT EXISTS pix_last_error text;

CREATE INDEX IF NOT EXISTS idx_k2cob_alvo_pix_cached_at
  ON public.k2cob_contratos_alvo (pix_cached_at);