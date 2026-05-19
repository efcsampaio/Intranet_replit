
TRUNCATE public.nap_geocode;

CREATE OR REPLACE FUNCTION public.get_naps_para_geocodificar(p_limit int DEFAULT 50)
RETURNS TABLE (
  prefixo_nap text,
  rua text,
  bairro text,
  numero_mediano int
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH rua_top AS (
    SELECT DISTINCT ON (prefixo_nap)
      prefixo_nap, rua, bairro, qtd_clientes_na_rua
    FROM public.nap_ruas
    WHERE rua IS NOT NULL AND rua <> ''
    ORDER BY prefixo_nap, qtd_clientes_na_rua DESC
  ),
  numeros AS (
    SELECT
      rt.prefixo_nap,
      rt.rua,
      rt.bairro,
      NULLIF(
        REGEXP_REPLACE(
          COALESCE(SPLIT_PART(c.endereco, ',', 2), ''),
          '[^0-9]', '', 'g'
        ), ''
      )::int AS numero
    FROM rua_top rt
    JOIN public.clientes_ixc c
      ON c.prefixo_nap = rt.prefixo_nap
     AND c.status_internet = 'A'
     AND c.endereco ILIKE rt.rua || '%'
    WHERE rt.prefixo_nap NOT IN (SELECT g.prefixo_nap FROM public.nap_geocode g)
  )
  SELECT
    prefixo_nap,
    rua,
    bairro,
    COALESCE(
      PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY numero)::int,
      1
    ) AS numero_mediano
  FROM numeros
  WHERE prefixo_nap IS NOT NULL
  GROUP BY prefixo_nap, rua, bairro
  ORDER BY prefixo_nap
  LIMIT p_limit;
$$;

REVOKE ALL ON FUNCTION public.get_naps_para_geocodificar(int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_naps_para_geocodificar(int) TO authenticated, service_role;

CREATE OR REPLACE VIEW public.nap_coords
WITH (security_invoker = true) AS
SELECT
  prefixo_nap,
  latitude AS lat,
  longitude AS lng,
  1 AS clientes_geo
FROM public.nap_geocode
WHERE latitude  IS NOT NULL
  AND longitude IS NOT NULL
  AND latitude  BETWEEN -23.85 AND -23.60
  AND longitude BETWEEN -46.70 AND -46.40;
