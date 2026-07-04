ALTER TABLE public.churn_contratos_hist
  ADD COLUMN IF NOT EXISTS motivo_cancelamento text;

CREATE OR REPLACE FUNCTION public.k2cob_churn_vigente_motivos(p_mes date)
RETURNS TABLE(fonte text, qtd integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH base AS (
    SELECT
      lower(coalesce(h.motivo_cancelamento, '')) AS motivo_raw
    FROM public.churn_contratos_hist h
    WHERE h.data_cancelamento IS NOT NULL
      AND date_trunc('month', h.data_cancelamento)::date = date_trunc('month', p_mes)::date
      AND h.data_renovacao IS NOT NULL
      AND h.data_cancelamento >= h.data_renovacao
      AND h.data_cancelamento < (h.data_renovacao + interval '12 months')::date
  ), classified AS (
    SELECT
      CASE
        WHEN motivo_raw ~ '(mudan[çc]a|endere[çc]o|mudou|mudan|transfer[êe]ncia)' THEN 'mudanca_endereco'
        WHEN motivo_raw ~ '(inadimpl|d[íi]vida|atraso|n[ãa]o pag|falta de pag|financeiro|desemprego|sem condi)' THEN 'inadimplencia'
        WHEN motivo_raw ~ '(insatisfa|reclama|lento|instab|p[ée]ssim|ruim|qualidade|suporte|atendimento)' THEN 'insatisfacao'
        ELSE 'outros'
      END AS fonte
    FROM base
  )
  SELECT fonte, count(*)::int AS qtd
  FROM classified
  GROUP BY fonte
  ORDER BY qtd DESC;
$$;

REVOKE ALL ON FUNCTION public.k2cob_churn_vigente_motivos(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.k2cob_churn_vigente_motivos(date) TO authenticated, service_role;