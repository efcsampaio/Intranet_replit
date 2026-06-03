ALTER TABLE public.k2cob_conversations
  ADD COLUMN IF NOT EXISTS pix_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS pix_titulo_id text,
  ADD COLUMN IF NOT EXISTS payment_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS payment_checked_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_k2cob_conv_aguardando_pagamento
  ON public.k2cob_conversations (status)
  WHERE status = 'aguardando_pagamento';