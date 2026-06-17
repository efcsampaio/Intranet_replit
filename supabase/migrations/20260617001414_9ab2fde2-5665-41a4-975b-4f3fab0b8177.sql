CREATE OR REPLACE FUNCTION public.atualizar_descricoes_naps()
 RETURNS TABLE(out_prefixo_nap text, out_descricao text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  WITH base AS (
    SELECT
      c.prefixo_nap AS pn,
      c.endereco,
      NULLIF(trim(regexp_replace(split_part(c.endereco, ',', 1), '\s*\([^)]*\)\s*', ' ', 'g')), '') AS logradouro,
      NULLIF((regexp_match(split_part(c.endereco, ',', 2), '(\d+)'))[1], '')::int AS numero,
      public.expand_bairro_abbrev(
        NULLIF(trim((regexp_match(split_part(c.endereco, ',', 1), '\(([^)]+)\)'))[1]), '')
      ) AS sub_bairro,
      NULLIF(trim((regexp_match(c.endereco, '—\s*([^,]+)'))[1]), '') AS bairro_formal
    FROM public.clientes_ixc c
    WHERE c.prefixo_nap IS NOT NULL
      AND c.endereco IS NOT NULL
      AND c.status_internet = 'A'
  ),
  base2 AS (
    SELECT pn, endereco, logradouro, numero,
           COALESCE(sub_bairro, bairro_formal) AS bairro
    FROM base
  ),
  log_top AS (
    SELECT DISTINCT ON (pn) pn, logradouro
    FROM base2
    WHERE logradouro IS NOT NULL
    GROUP BY pn, logradouro
    ORDER BY pn, count(*) DESC, logradouro
  ),
  bai_top AS (
    SELECT DISTINCT ON (pn) pn, bairro
    FROM base2
    WHERE bairro IS NOT NULL
    GROUP BY pn, bairro
    ORDER BY pn, count(*) DESC, bairro
  ),
  agg AS (
    SELECT
      b.pn,
      count(DISTINCT b.logradouro) FILTER (WHERE b.logradouro IS NOT NULL) AS qtd_logradouros,
      array_agg(DISTINCT b.logradouro) FILTER (WHERE b.logradouro IS NOT NULL) AS logradouros,
      count(*) AS total_clientes_ativos_nap,
      min(b.numero) AS num_min_nap,
      max(b.numero) AS num_max_nap
    FROM base2 b
    GROUP BY b.pn
  ),
  topo AS (
    SELECT
      a.pn,
      lt.logradouro AS logradouro_freq,
      bt.bairro AS bairro_base,
      a.qtd_logradouros,
      a.logradouros,
      a.total_clientes_ativos_nap,
      a.num_min_nap,
      a.num_max_nap
    FROM agg a
    LEFT JOIN log_top lt ON lt.pn = a.pn
    LEFT JOIN bai_top bt ON bt.pn = a.pn
  ),
  geo AS (
    SELECT
      g.prefixo_nap AS pn,
      NULLIF(trim(split_part(g.endereco_usado, ',', 1)), '') AS rua_geo
    FROM public.nap_geocode g
  ),
  final AS (
    SELECT
      t.pn,
      COALESCE(gx.rua_geo, t.logradouro_freq) AS logradouro_base,
      t.bairro_base,
      t.qtd_logradouros,
      t.logradouros,
      CASE WHEN COALESCE(t.qtd_logradouros,0) <= 1 THEN t.num_min_nap ELSE NULL END AS num_min,
      CASE WHEN COALESCE(t.qtd_logradouros,0) <= 1 THEN t.num_max_nap ELSE NULL END AS num_max,
      t.total_clientes_ativos_nap AS total_clientes,
      'NAP ' || t.pn || ' - '
        || COALESCE(gx.rua_geo, t.logradouro_freq, 'logradouro desconhecido')
        || COALESCE(' - ' || t.bairro_base, '')
        || CASE
             WHEN COALESCE(t.qtd_logradouros, 0) > 1
               THEN ' (atende mais ' || (t.qtd_logradouros - 1)
                    || CASE WHEN (t.qtd_logradouros - 1) = 1 THEN ' logradouro)' ELSE ' logradouros)' END
             WHEN t.num_min_nap IS NOT NULL AND t.num_max_nap IS NOT NULL
               THEN ', atende atualmente dos números ' || t.num_min_nap || ' ao ' || t.num_max_nap
             ELSE ''
           END AS descricao
    FROM topo t
    LEFT JOIN geo gx ON gx.pn = t.pn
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
      WHERE
        d.descricao        IS DISTINCT FROM EXCLUDED.descricao
        OR d.logradouro_base IS DISTINCT FROM EXCLUDED.logradouro_base
        OR d.bairro_base     IS DISTINCT FROM EXCLUDED.bairro_base
        OR d.num_min         IS DISTINCT FROM EXCLUDED.num_min
        OR d.num_max         IS DISTINCT FROM EXCLUDED.num_max
        OR d.total_clientes  IS DISTINCT FROM EXCLUDED.total_clientes
        OR d.qtd_logradouros IS DISTINCT FROM EXCLUDED.qtd_logradouros
        OR d.logradouros     IS DISTINCT FROM EXCLUDED.logradouros
    RETURNING d.prefixo_nap, d.descricao
  )
  SELECT u.prefixo_nap, u.descricao FROM upserted u;
END;
$function$;