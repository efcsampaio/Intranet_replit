CREATE OR REPLACE VIEW public.nap_commercial
WITH (security_invoker = false)
AS
SELECT
  n.prefixo_nap,
  COALESCE(n.nome_exibido, n.prefixo_nap) AS nome_exibido,
  n.bairro_base AS bairro,
  g.latitude  AS lat,
  g.longitude AS lng,
  COALESCE(o.capacidade, 16) AS capacidade,
  COALESCE(o.total_ativos, 0)::int AS ocupados,
  GREATEST(COALESCE(o.capacidade, 16) - COALESCE(o.total_ativos, 0)::int, 0) AS livres,
  CASE
    WHEN COALESCE(o.capacidade, 0) > 0
      THEN ROUND((COALESCE(o.total_ativos, 0)::numeric / o.capacidade) * 100, 1)
    ELSE NULL
  END AS ocupacao_pct,
  COALESCE(o.cancelados_ultimo_ano, 0)::int AS cancelados_prox_12m,
  n.atualizado_em AS updated_at
FROM public.naps n
LEFT JOIN public.nap_geocode g ON g.prefixo_nap = n.prefixo_nap
LEFT JOIN public.nap_ocupacao o ON o.numero_nap = n.prefixo_nap
WHERE g.latitude IS NOT NULL AND g.longitude IS NOT NULL;

GRANT SELECT ON public.nap_commercial TO authenticated;
GRANT SELECT ON public.nap_commercial TO service_role;

CREATE TABLE IF NOT EXISTS public.atlas_nap_score (
  prefixo_nap  text PRIMARY KEY REFERENCES public.naps(prefixo_nap) ON DELETE CASCADE,
  score        integer NOT NULL CHECK (score >= 0 AND score <= 100),
  componentes  jsonb NOT NULL DEFAULT '{}'::jsonb,
  computed_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_atlas_nap_score_score ON public.atlas_nap_score (score DESC);

GRANT SELECT ON public.atlas_nap_score TO authenticated;
GRANT ALL    ON public.atlas_nap_score TO service_role;

ALTER TABLE public.atlas_nap_score ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated read atlas score"
  ON public.atlas_nap_score
  FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "Service role manages atlas score"
  ON public.atlas_nap_score
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);
