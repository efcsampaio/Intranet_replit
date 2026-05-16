
ALTER TABLE public.churn_campaigns
  ADD COLUMN IF NOT EXISTS segunda_chamada_em timestamptz,
  ADD COLUMN IF NOT EXISTS handoff_humano_em timestamptz,
  ADD COLUMN IF NOT EXISTS handoff_humano_due_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_churn_segunda_chamada
  ON public.churn_campaigns (segunda_chamada_em)
  WHERE segunda_chamada_em IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_churn_handoff_due
  ON public.churn_campaigns (handoff_humano_due_at)
  WHERE handoff_humano_em IS NULL AND handoff_humano_due_at IS NOT NULL;
