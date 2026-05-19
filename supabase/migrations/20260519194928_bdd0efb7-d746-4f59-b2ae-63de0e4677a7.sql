CREATE OR REPLACE VIEW public.nap_coords WITH (security_invoker = true) AS
WITH rua_principal AS (
  SELECT
    prefixo_nap,
    rua,
    bairro,
    qtd_clientes_na_rua,
    ROW_NUMBER() OVER (
      PARTITION BY prefixo_nap
      ORDER BY qtd_clientes_na_rua DESC, rua
    ) AS rn
  FROM public.nap_ruas
  WHERE rua IS NOT NULL AND rua <> ''
),
rua_top AS (
  SELECT prefixo_nap, rua, bairro
  FROM rua_principal
  WHERE rn = 1
),
clientes_geo AS (
  SELECT
    c.prefixo_nap,
    c.id_cliente,
    g.latitude,
    g.longitude
  FROM public.clientes_ixc c
  JOIN public.clientes_geolocalizacao g ON g.id_cliente = c.id_cliente
  JOIN rua_top rt ON rt.prefixo_nap = c.prefixo_nap
  WHERE c.status_internet = 'A'
    AND g.latitude IS NOT NULL
    AND g.longitude IS NOT NULL
    AND c.endereco ILIKE rt.rua || '%'
),
representante AS (
  SELECT DISTINCT ON (prefixo_nap)
    prefixo_nap,
    latitude,
    longitude
  FROM clientes_geo
  ORDER BY prefixo_nap, id_cliente
)
SELECT
  prefixo_nap,
  latitude::float8  AS lat,
  longitude::float8 AS lng,
  1::int            AS clientes_geo
FROM representante;