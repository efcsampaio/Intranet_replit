
-- Adiciona campos para gestão de ciclo de vida das campanhas de winback
ALTER TABLE public.churn_campaigns
  ADD COLUMN IF NOT EXISTS campaign_label TEXT,
  ADD COLUMN IF NOT EXISTS campaign_lifecycle TEXT NOT NULL DEFAULT 'ativa',
  ADD COLUMN IF NOT EXISTS current_provider TEXT,
  ADD COLUMN IF NOT EXISTS winback_note TEXT;

-- Constraint para garantir valores válidos do ciclo de vida
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'churn_campaigns_lifecycle_check'
  ) THEN
    ALTER TABLE public.churn_campaigns
      ADD CONSTRAINT churn_campaigns_lifecycle_check
      CHECK (campaign_lifecycle IN ('ativa','pausada','encerrada'));
  END IF;
END $$;

-- Índice para filtrar/agrupar por label
CREATE INDEX IF NOT EXISTS idx_churn_campaigns_label ON public.churn_campaigns(campaign_label);
CREATE INDEX IF NOT EXISTS idx_churn_campaigns_lifecycle ON public.churn_campaigns(campaign_lifecycle);
