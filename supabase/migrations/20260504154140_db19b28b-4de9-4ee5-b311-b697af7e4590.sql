-- Adiciona campos de acompanhamento de winback em churn_campaigns
ALTER TABLE public.churn_campaigns
  ADD COLUMN IF NOT EXISTS status_winback text NOT NULL DEFAULT 'nao_acionado',
  ADD COLUMN IF NOT EXISTS total_tentativas integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ultimo_contato_em timestamptz,
  ADD COLUMN IF NOT EXISTS responsavel_id uuid,
  ADD COLUMN IF NOT EXISTS recuperado_em timestamptz,
  ADD COLUMN IF NOT EXISTS recuperado_origem text;

-- Constraint de valores válidos para status_winback
ALTER TABLE public.churn_campaigns
  DROP CONSTRAINT IF EXISTS churn_campaigns_status_winback_check;
ALTER TABLE public.churn_campaigns
  ADD CONSTRAINT churn_campaigns_status_winback_check
  CHECK (status_winback IN ('nao_acionado','acionado','respondeu','interesse','sem_interesse','recuperado'));

-- Índice para filtros por status
CREATE INDEX IF NOT EXISTS idx_churn_campaigns_status_winback
  ON public.churn_campaigns (status_winback);

CREATE INDEX IF NOT EXISTS idx_churn_campaigns_ultimo_contato
  ON public.churn_campaigns (ultimo_contato_em DESC);

-- Backfill: deriva status_winback dos campos existentes para registros já criados
UPDATE public.churn_campaigns
SET status_winback = CASE
  WHEN status = 'converted' THEN 'recuperado'
  WHEN status = 'ready_for_sales' THEN 'interesse'
  WHEN status = 'responded' THEN 'respondeu'
  WHEN status = 'sent' THEN 'acionado'
  WHEN status = 'pending' THEN 'nao_acionado'
  ELSE 'nao_acionado'
END
WHERE status_winback = 'nao_acionado' AND status IS NOT NULL;

-- Backfill: tentativas = 1 para quem já teve sent_at
UPDATE public.churn_campaigns
SET total_tentativas = 1, ultimo_contato_em = sent_at
WHERE sent_at IS NOT NULL AND total_tentativas = 0;

-- Backfill: recuperado_em = converted_at
UPDATE public.churn_campaigns
SET recuperado_em = converted_at, recuperado_origem = 'manual'
WHERE converted_at IS NOT NULL AND recuperado_em IS NULL;