ALTER TABLE public.ixc_enriquecer ADD COLUMN IF NOT EXISTS auto_aborted_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_ixc_enriquecer_auto_abort_candidates
  ON public.ixc_enriquecer (error_count)
  WHERE enriched_at IS NULL AND auto_aborted_at IS NULL;