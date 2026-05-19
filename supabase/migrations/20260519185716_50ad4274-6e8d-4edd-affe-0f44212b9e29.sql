CREATE OR REPLACE VIEW public.nap_resumo
WITH (security_invoker = true) AS
SELECT
  prefixo_nap,
  MAX(total_clientes_nap) AS total_clientes_nap,
  MAX(ocupacao_pct) AS ocupacao_pct,
  MAX(status_cor) AS status_cor,
  ARRAY_AGG(DISTINCT bairro ORDER BY bairro) AS bairros,
  COUNT(DISTINCT rua) AS qtd_ruas
FROM public.nap_ruas
GROUP BY prefixo_nap;