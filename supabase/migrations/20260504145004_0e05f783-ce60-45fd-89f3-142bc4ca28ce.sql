
CREATE TABLE IF NOT EXISTS public.dashboard_historico_cache (
  kind text NOT NULL,
  period_key text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  refreshed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, period_key)
);

ALTER TABLE public.dashboard_historico_cache ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated can read historico cache"
ON public.dashboard_historico_cache FOR SELECT
TO authenticated USING (true);

CREATE POLICY "Authenticated can insert historico cache"
ON public.dashboard_historico_cache FOR INSERT
TO authenticated WITH CHECK (true);

CREATE POLICY "Authenticated can update historico cache"
ON public.dashboard_historico_cache FOR UPDATE
TO authenticated USING (true) WITH CHECK (true);

CREATE INDEX IF NOT EXISTS idx_dashboard_historico_cache_kind ON public.dashboard_historico_cache(kind);
