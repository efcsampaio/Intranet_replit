
CREATE OR REPLACE FUNCTION public.get_naps_para_geocodificar(p_limit integer DEFAULT 50)
 RETURNS TABLE(prefixo_nap text, rua text, bairro text, numero_mediano integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    WHERE NOT EXISTS (
      SELECT 1 FROM public.nap_geocode g
      WHERE g.prefixo_nap = rt.prefixo_nap
        AND g.latitude IS NOT NULL
        AND g.longitude IS NOT NULL
    )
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
$function$;
