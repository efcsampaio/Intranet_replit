ALTER TABLE public.naps
  ADD COLUMN IF NOT EXISTS qtd_logradouros INTEGER,
  ADD COLUMN IF NOT EXISTS logradouros TEXT[];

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
      AND c.status_internet = 'A'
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
      (SELECT br.bairro FROM bai_freq br WHERE br.pn = b.pn AND br.rk = 1) AS bairro_base,
      count(DISTINCT b.logradouro) FILTER (WHERE b.logradouro IS NOT NULL) AS qtd_logradouros,
      array_agg(DISTINCT b.logradouro) FILTER (WHERE b.logradouro IS NOT NULL) AS logradouros,
      count(*) AS total_clientes_all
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
      t.qtd_logradouros,
      t.logradouros,
      n.num_min,
      n.num_max,
      COALESCE(n.total_clientes, t.total_clientes_all, 0) AS total_clientes,
      CASE
        WHEN COALESCE(t.qtd_logradouros, 0) > 1 THEN
          'NAP ' || t.pn || ' - '
            || COALESCE(t.bairro_base, 'bairro desconhecido')
            || ' (atende ' || t.total_clientes_all
            || ' clientes em ' || t.qtd_logradouros
            || ' logradouros diferentes)'
        ELSE
          'NAP ' || t.pn || ' - '
            || COALESCE(t.logradouro_base, 'logradouro desconhecido')
            || COALESCE(', ' || t.bairro_base, '')
            || CASE
                 WHEN n.num_min IS NOT NULL AND n.num_max IS NOT NULL
                   THEN ', atende atualmente dos números ' || n.num_min || ' ao ' || n.num_max
                 ELSE ''
               END
      END AS descricao
    FROM topo t
    LEFT JOIN nums n ON n.pn = t.pn
  ),
  upserted AS (
    INSERT INTO public.naps AS d
      (prefixo_nap, descricao, logradouro_base, bairro_base, num_min, num_max, total_clientes, qtd_logradouros, logradouros, atualizado_em)
    SELECT f.pn, f.descricao, f.logradouro_base, f.bairro_base, f.num_min, f.num_max, f.total_clientes, f.qtd_logradouros, f.logradouros, now()
    FROM final f
    ON CONFLICT (prefixo_nap) DO UPDATE
      SET descricao = EXCLUDED.descricao,
          logradouro_base = EXCLUDED.logradouro_base,
          bairro_base = EXCLUDED.bairro_base,
          num_min = EXCLUDED.num_min,
          num_max = EXCLUDED.num_max,
          total_clientes = EXCLUDED.total_clientes,
          qtd_logradouros = EXCLUDED.qtd_logradouros,
          logradouros = EXCLUDED.logradouros,
          atualizado_em = now()
    RETURNING d.prefixo_nap, d.descricao
  )
  SELECT u.prefixo_nap, u.descricao FROM upserted u;
END;
$$;

SELECT public.atualizar_descricoes_naps();