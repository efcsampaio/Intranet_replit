CREATE OR REPLACE VIEW public.nap_coords WITH (security_invoker = true) AS
WITH clientes_geo AS (
  SELECT
    c.prefixo_nap,
    c.id_cliente,
    g.latitude,
    g.longitude
  FROM public.clientes_ixc c
  JOIN public.clientes_geolocalizacao g ON g.id_cliente = c.id_cliente
  WHERE c.status_internet = 'A'
    AND c.prefixo_nap IS NOT NULL
    AND c.prefixo_nap <> ''
    AND g.latitude IS NOT NULL
    AND g.longitude IS NOT NULL
),
representante AS (
  SELECT DISTINCT ON (prefixo_nap)
    prefixo_nap,
    id_cliente,
    latitude,
    longitude
  FROM clientes_geo
  ORDER BY prefixo_nap, id_cliente
),
contagem AS (
  SELECT prefixo_nap, COUNT(*)::int AS clientes_geo
  FROM clientes_geo
  GROUP BY prefixo_nap
)
SELECT
  r.prefixo_nap,
  r.latitude::float8  AS lat,
  r.longitude::float8 AS lng,
  c.clientes_geo
FROM representante r
JOIN contagem c USING (prefixo_nap);