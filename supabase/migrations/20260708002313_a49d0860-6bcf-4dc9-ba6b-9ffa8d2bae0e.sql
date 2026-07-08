
ALTER TABLE public.atlas_opportunities
  ADD COLUMN IF NOT EXISTS current_provider VARCHAR(50),
  ADD COLUMN IF NOT EXISTS main_complaints TEXT,
  ADD COLUMN IF NOT EXISTS contract_status VARCHAR(50),
  ADD COLUMN IF NOT EXISTS willingness_to_change VARCHAR(50),
  ADD COLUMN IF NOT EXISTS best_contact_window VARCHAR(100),
  ADD COLUMN IF NOT EXISTS enrichment_score NUMERIC(3,2),
  ADD COLUMN IF NOT EXISTS enriched_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reposition_scheduled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reposition_reason VARCHAR(255),
  ADD COLUMN IF NOT EXISTS reposition_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_repositioned_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_atlas_opps_reposition_due
  ON public.atlas_opportunities (reposition_scheduled_at)
  WHERE status = 'ENRIQUECIDO_AGUARDANDO_REPOSICIONAMENTO';

CREATE INDEX IF NOT EXISTS idx_atlas_opps_enriched_at
  ON public.atlas_opportunities (enriched_at)
  WHERE enriched_at IS NOT NULL;
