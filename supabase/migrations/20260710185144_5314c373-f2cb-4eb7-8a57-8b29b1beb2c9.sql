
CREATE OR REPLACE FUNCTION public.k2_norm_name(s text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT upper(
    translate(
      trim(regexp_replace(coalesce(s,''), '\s+', ' ', 'g')),
      'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ',
      'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC'
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.match_ixc_by_names(names text[])
RETURNS TABLE(match_key text, id_cliente bigint, nome text, status_cliente text, status_internet text, cidade text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH input AS (
    SELECT DISTINCT public.k2_norm_name(n) AS k
    FROM unnest(names) AS n
    WHERE n IS NOT NULL AND length(trim(n)) > 0
  ),
  ranked AS (
    SELECT
      public.k2_norm_name(c.nome) AS k,
      c.id_cliente, c.nome, c.status_cliente, c.status_internet, c.cidade,
      row_number() OVER (
        PARTITION BY public.k2_norm_name(c.nome)
        ORDER BY
          CASE WHEN c.status_cliente ILIKE '%ativo%' THEN 0 ELSE 1 END,
          c.id_cliente DESC
      ) AS rn
    FROM public.clientes_ixc c
    WHERE public.k2_norm_name(c.nome) IN (SELECT k FROM input)
  )
  SELECT k AS match_key, id_cliente, nome, status_cliente, status_internet, cidade
  FROM ranked
  WHERE rn = 1;
$$;

GRANT EXECUTE ON FUNCTION public.match_ixc_by_names(text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.k2_norm_name(text) TO authenticated;
