
CREATE OR REPLACE FUNCTION public.expand_bairro_abbrev(p text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $$
DECLARE
  s text;
BEGIN
  IF p IS NULL THEN RETURN NULL; END IF;
  s := trim(regexp_replace(p, '\s+', ' ', 'g'));
  -- expandir tokens comuns (case-insensitive, word boundary)
  s := regexp_replace(s, '\mVl\.?\M',  'Vila',     'gi');
  s := regexp_replace(s, '\mVla\.?\M', 'Vila',     'gi');
  s := regexp_replace(s, '\mJd\.?\M',  'Jardim',   'gi');
  s := regexp_replace(s, '\mPq\.?\M',  'Parque',   'gi');
  s := regexp_replace(s, '\mAt\.?\M',  'Alto',     'gi');
  s := regexp_replace(s, '\mPto\.?\M', 'Porto',    'gi');
  s := regexp_replace(s, '\mSt\.?\M',  'Sítio',    'gi');
  s := regexp_replace(s, '\mSto\.?\M', 'Santo',    'gi');
  s := regexp_replace(s, '\mSta\.?\M', 'Santa',    'gi');
  s := regexp_replace(s, '\mS\.?\M',   'São',      'gi');
  s := regexp_replace(s, '\mN\.?Sra\.?\M', 'Nossa Senhora', 'gi');
  s := regexp_replace(s, '\mB\.?\M',   'Bela',     'gi');
  s := regexp_replace(s, '\mCj\.?\M',  'Conjunto', 'gi');
  s := regexp_replace(s, '\mCh\.?\M',  'Chácara',  'gi');
  s := regexp_replace(s, '\mRes\.?\M', 'Residencial','gi');
  RETURN trim(regexp_replace(s, '\s+', ' ', 'g'));
END;
$$;

CREATE OR REPLACE FUNCTION public.atualizar_descricoes_naps()
RETURNS TABLE(out_prefixo_nap text, out_descricao text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  RETURN QUERY
  WITH base AS (
    SELECT
      c.prefixo_nap AS pn,
      c.endereco,
      -- logradouro "limpo" (sem o conteúdo entre parênteses)
      NULLIF(trim(regexp_replace(split_part(c.endereco, ',', 1), '\s*\([^)]*\)\s*', ' ', 'g')), '') AS logradouro,
      NULLIF((regexp_match(split_part(c.endereco, ',', 2), '(\d+)'))[1], '')::int AS numero,
      -- sub-bairro extraído dos parênteses do logradouro (prioritário)
      public.expand_bairro_abbrev(
        NULLIF(trim((regexp_match(split_part(c.endereco, ',', 1), '\(([^)]+)\)'))[1]), '')
      ) AS sub_bairro,
      -- bairro formal após o "—" (fallback)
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
  log_freq AS (
    SELECT pn, logradouro, count(*) AS n,
           row_number() OVER (PARTITION BY pn ORDER BY count(*) DESC, logradouro) AS rk
    FROM base2 WHERE logradouro IS NOT NULL
    GROUP BY pn, logradouro
  ),
  bai_freq AS (
    SELECT pn, bairro, count(*) AS n,
           row_number() OVER (PARTITION BY pn ORDER BY count(*) DESC, bairro) AS rk
    FROM base2 WHERE bairro IS NOT NULL
    GROUP BY pn, bairro
  ),
  topo AS (
    SELECT
      b.pn,
      (SELECT l.logradouro FROM log_freq l WHERE l.pn = b.pn AND l.rk = 1) AS logradouro_base,
      (SELECT br.bairro FROM bai_freq br WHERE br.pn = b.pn AND br.rk = 1) AS bairro_base,
      count(DISTINCT b.logradouro) FILTER (WHERE b.logradouro IS NOT NULL) AS qtd_logradouros,
      array_agg(DISTINCT b.logradouro) FILTER (WHERE b.logradouro IS NOT NULL) AS logradouros,
      count(*) AS total_clientes_ativos_nap,
      min(b.numero) AS num_min_nap,
      max(b.numero) AS num_max_nap
    FROM base2 b
    GROUP BY b.pn
  ),
  final AS (
    SELECT
      t.pn,
      t.logradouro_base,
      t.bairro_base,
      t.qtd_logradouros,
      t.logradouros,
      CASE WHEN COALESCE(t.qtd_logradouros,0) <= 1 THEN t.num_min_nap ELSE NULL END AS num_min,
      CASE WHEN COALESCE(t.qtd_logradouros,0) <= 1 THEN t.num_max_nap ELSE NULL END AS num_max,
      t.total_clientes_ativos_nap AS total_clientes,
      CASE
        WHEN COALESCE(t.qtd_logradouros, 0) > 1 THEN
          'NAP ' || t.pn || ' - '
            || COALESCE(t.bairro_base, 'bairro desconhecido')
            || ' (atende ' || t.total_clientes_ativos_nap
            || ' clientes em ' || t.qtd_logradouros
            || ' logradouros diferentes)'
        ELSE
          'NAP ' || t.pn || ' - '
            || COALESCE(t.logradouro_base, 'logradouro desconhecido')
            || COALESCE(', ' || t.bairro_base, '')
            || CASE
                 WHEN t.num_min_nap IS NOT NULL AND t.num_max_nap IS NOT NULL
                   THEN ', atende atualmente dos números ' || t.num_min_nap || ' ao ' || t.num_max_nap
                 ELSE ''
               END
      END AS descricao
    FROM topo t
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

-- Regenera todas as descrições agora
SELECT public.atualizar_descricoes_naps();
