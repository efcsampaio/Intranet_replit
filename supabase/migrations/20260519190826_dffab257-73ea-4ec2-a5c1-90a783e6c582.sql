CREATE OR REPLACE VIEW public.nap_ruas
WITH (security_invoker = true) AS
WITH clientes_ativos AS (
  SELECT
    c.prefixo_nap,
    TRIM((regexp_match(c.endereco, '^([^,]+),'))[1]) AS logradouro,
    TRIM((regexp_match(c.endereco, '[—–]\s*([^,]+)'))[1]) AS bairro,
    COUNT(*) AS qtd_clientes_na_rua
  FROM public.clientes_ixc c
  WHERE c.status_internet = 'A'
    AND c.prefixo_nap IS NOT NULL
    AND c.prefixo_nap != ''
  GROUP BY c.prefixo_nap, 
    TRIM((regexp_match(c.endereco, '^([^,]+),'))[1]),
    TRIM((regexp_match(c.endereco, '[—–]\s*([^,]+)'))[1])
),
nap_totais AS (
  SELECT
    prefixo_nap,
    SUM(qtd_clientes_na_rua) AS total_clientes_nap
  FROM clientes_ativos
  GROUP BY prefixo_nap
)
SELECT
  ca.prefixo_nap,
  ca.logradouro AS rua,
  ca.bairro,
  ca.qtd_clientes_na_rua,
  nt.total_clientes_nap,
  16 AS capacidade,
  ROUND((nt.total_clientes_nap::decimal / 16) * 100, 1) AS ocupacao_pct,
  CASE
    WHEN nt.total_clientes_nap <= 10 THEN 'verde'
    WHEN nt.total_clientes_nap <= 16 THEN 'amarelo'
    ELSE 'vermelho'
  END AS status_cor
FROM clientes_ativos ca
JOIN nap_totais nt ON nt.prefixo_nap = ca.prefixo_nap;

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