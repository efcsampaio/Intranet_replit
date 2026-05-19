
DROP FUNCTION IF EXISTS public.atualizar_descricoes_naps();

CREATE OR REPLACE FUNCTION public.atualizar_descricoes_naps()
RETURNS TABLE(out_prefixo_nap text, out_descricao text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH base AS (
    SELECT
      c.prefixo_nap AS pn,
      c.endereco,
      NULLIF(trim(regexp_replace(split_part(c.endereco, ',', 1), '\s*\([^)]*\)\s*', ' ', 'g')), '') AS logradouro,
      NULLIF((regexp_match(split_part(c.endereco, ',', 2), '(\d+)'))[1], '')::int AS numero,
      NULLIF(trim((regexp_match(c.endereco, '—\s*([^,]+)'))[1]), '') AS bairro
    FROM public.clientes_ixc c
    WHERE c.prefixo_nap IS NOT NULL
      AND c.endereco IS NOT NULL
      AND (
        (EXISTS (SELECT 1 FROM public.clientes_ixc x WHERE x.status_internet = 'A')
         AND c.status_internet = 'A')
        OR NOT EXISTS (SELECT 1 FROM public.clientes_ixc x WHERE x.status_internet = 'A')
      )
  ),
  log_freq AS (
    SELECT pn, logradouro, count(*) AS n,
           row_number() OVER (PARTITION BY pn ORDER BY count(*) DESC, logradouro) AS rk
    FROM base WHERE logradouro IS NOT NULL
    GROUP BY pn, logradouro
  ),
  bai_freq AS (
    SELECT pn, bairro, count(*) AS n,
           row_number() OVER (PARTITION BY pn ORDER BY count(*) DESC, bairro) AS rk
    FROM base WHERE bairro IS NOT NULL
    GROUP BY pn, bairro
  ),
  topo AS (
    SELECT
      b.pn,
      (SELECT l.logradouro FROM log_freq l WHERE l.pn = b.pn AND l.rk = 1) AS logradouro_base,
      (SELECT br.bairro FROM bai_freq br WHERE br.pn = b.pn AND br.rk = 1) AS bairro_base
    FROM base b
    GROUP BY b.pn
  ),
  nums AS (
    SELECT
      b.pn,
      min(b.numero) AS num_min,
      max(b.numero) AS num_max,
      count(*) AS total_clientes
    FROM base b
    JOIN topo t ON t.pn = b.pn
    WHERE b.logradouro IS NOT DISTINCT FROM t.logradouro_base
      AND b.bairro IS NOT DISTINCT FROM t.bairro_base
      AND b.numero IS NOT NULL
    GROUP BY b.pn
  ),
  final AS (
    SELECT
      t.pn,
      t.logradouro_base,
      t.bairro_base,
      n.num_min,
      n.num_max,
      COALESCE(n.total_clientes, 0) AS total_clientes,
      'NAP ' || t.pn || ' - '
        || COALESCE(t.logradouro_base, 'logradouro desconhecido')
        || COALESCE(', ' || t.bairro_base, '')
        || CASE
             WHEN n.num_min IS NOT NULL AND n.num_max IS NOT NULL
               THEN ', atende atualmente dos números ' || n.num_min || ' ao ' || n.num_max
             ELSE ''
           END AS descricao
    FROM topo t
    LEFT JOIN nums n ON n.pn = t.pn
  ),
  upserted AS (
    INSERT INTO public.naps AS d
      (prefixo_nap, descricao, logradouro_base, bairro_base, num_min, num_max, total_clientes, atualizado_em)
    SELECT f.pn, f.descricao, f.logradouro_base, f.bairro_base, f.num_min, f.num_max, f.total_clientes, now()
    FROM final f
    ON CONFLICT (prefixo_nap) DO UPDATE
      SET descricao = EXCLUDED.descricao,
          logradouro_base = EXCLUDED.logradouro_base,
          bairro_base = EXCLUDED.bairro_base,
          num_min = EXCLUDED.num_min,
          num_max = EXCLUDED.num_max,
          total_clientes = EXCLUDED.total_clientes,
          atualizado_em = now()
    RETURNING d.prefixo_nap, d.descricao
  )
  SELECT u.prefixo_nap, u.descricao FROM upserted u;
END;
$$;
