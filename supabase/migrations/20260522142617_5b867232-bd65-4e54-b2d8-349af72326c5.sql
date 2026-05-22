CREATE OR REPLACE VIEW public.nap_ocupacao AS
WITH prefixos AS (
  SELECT caixas_nap.prefixo_login AS prefixo,
         caixas_nap.numero_caixa,
         caixas_nap.capacidade_portas,
         (caixas_nap.id)::text AS id
    FROM caixas_nap
  UNION
  SELECT DISTINCT clientes_ixc.prefixo_nap,
         NULL::integer,
         NULL::integer,
         ('auto-'::text || clientes_ixc.prefixo_nap)
    FROM clientes_ixc
   WHERE clientes_ixc.prefixo_nap IS NOT NULL
     AND clientes_ixc.prefixo_nap NOT IN (SELECT prefixo_login FROM caixas_nap)
  UNION
  SELECT DISTINCT n.prefixo_nap,
         NULL::integer,
         NULL::integer,
         ('nap-'::text || n.prefixo_nap)
    FROM naps n
   WHERE n.prefixo_nap IS NOT NULL
     AND n.prefixo_nap NOT IN (SELECT prefixo_login FROM caixas_nap)
     AND n.prefixo_nap NOT IN (SELECT DISTINCT prefixo_nap FROM clientes_ixc WHERE prefixo_nap IS NOT NULL)
)
SELECT p.id,
       p.numero_caixa,
       p.prefixo AS numero_nap,
       COALESCE(p.capacidade_portas, 16) AS capacidade,
       count(c.id_cliente) FILTER (WHERE c.status_internet IN ('A','CA','FA','CM','AA')) AS total_ativos,
       count(c.id_cliente) FILTER (WHERE c.status_internet = 'D' AND c.data_cancelamento >= (now() - interval '1 year')::date) AS cancelados_ultimo_ano,
       round(((count(c.id_cliente) FILTER (WHERE c.status_internet IN ('A','CA','FA','CM','AA')))::numeric
              / NULLIF(COALESCE(p.capacidade_portas, 16), 0)::numeric) * 100, 1) AS ocupacao_pct
  FROM prefixos p
  LEFT JOIN clientes_ixc c ON c.prefixo_nap = p.prefixo
 GROUP BY p.id, p.numero_caixa, p.prefixo, p.capacidade_portas;