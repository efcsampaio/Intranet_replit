CREATE OR REPLACE VIEW public.nap_ocupacao AS
SELECT
  n.id,
  n.numero_caixa,
  n.prefixo_login AS numero_nap,
  COALESCE(n.capacidade_portas, 16) AS capacidade,
  COUNT(c.id_cliente) FILTER (WHERE c.status_internet = 'A') AS total_ativos,
  COUNT(c.id_cliente) FILTER (
    WHERE c.status_internet = 'C'
      AND c.data_cancelamento >= (NOW() - INTERVAL '1 year')::date
  ) AS cancelados_ultimo_ano,
  ROUND(
    COUNT(c.id_cliente) FILTER (WHERE c.status_internet = 'A')::numeric
    / NULLIF(COALESCE(n.capacidade_portas, 16), 0) * 100, 1
  ) AS ocupacao_pct
FROM public.caixas_nap n
LEFT JOIN public.clientes_ixc c ON c.prefixo_nap = n.prefixo_login
GROUP BY n.id, n.numero_caixa, n.prefixo_login, n.capacidade_portas;