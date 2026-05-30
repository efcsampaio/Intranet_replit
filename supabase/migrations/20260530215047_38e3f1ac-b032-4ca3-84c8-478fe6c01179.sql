-- 1) Habilita pg_trgm para fuzzy matching de ruas
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;

-- 2) Robustece normalize_street: remove artigos (do/da/dos/das/de) e
-- sufixos comuns vindos do KMZ ("lot n cidade", "loteamento", "jd", etc.)
CREATE OR REPLACE FUNCTION public.normalize_street(p text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  WITH base AS (
    SELECT trim(translate(
      lower(coalesce(p, '')),
      'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
      'aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn'
    )) AS t
  ),
  sem_tipo AS (
    SELECT regexp_replace(
      t,
      '^(rua|av\.?|avenida|tv\.?|travessa|al\.?|alameda|pra[cç]a|rod\.?|rodovia|estr\.?|estrada|r\.|viela|servidao|servidão|largo)\s+',
      ''
    ) AS t FROM base
  ),
  sem_sufixo AS (
    -- remove sufixos típicos vindos do cadastro/KMZ
    SELECT regexp_replace(
      t,
      '\s+(lot\s+n\s+cidade|lot\.?|loteamento|n\s+cidade|nova\s+cidade|cidade|jd\.?|jardim|vl\.?|vila|pq\.?|parque|cj\.?|conjunto|res\.?|residencial)\b',
      '',
      'gi'
    ) AS t FROM sem_tipo
  ),
  sem_artigos AS (
    -- remove artigos isolados (do, da, dos, das, de) entre palavras e no início
    SELECT regexp_replace(t, '\m(do|da|dos|das|de)\M', '', 'gi') AS t FROM sem_sufixo
  )
  SELECT trim(regexp_replace(t, '\s+', ' ', 'g')) FROM sem_artigos;
$function$;

-- 3) Adiciona fallback fuzzy ao resolve_nap_prefixo:
-- mantém os passos atuais e, ao final, tenta pg_trgm similarity >= 0.65
-- contra logradouro_base e logradouros[] das NAPs.
CREATE OR REPLACE FUNCTION public.resolve_nap_prefixo(p_rua text, p_numero text)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $function$
DECLARE
  v_num int;
  v_rua_norm text;
  v_prefixo text;
BEGIN
  v_num := NULLIF(regexp_replace(coalesce(p_numero, ''), '\D', '', 'g'), '')::int;
  v_rua_norm := public.normalize_street(p_rua);

  IF v_rua_norm = '' OR v_rua_norm IS NULL THEN
    RETURN NULL;
  END IF;

  -- 1) Faixa exata em nap_faixa_numeracao
  IF v_num IS NOT NULL THEN
    SELECT f.prefixo_nap INTO v_prefixo
      FROM public.nap_faixa_numeracao f
     WHERE public.normalize_street(f.rua) = v_rua_norm
       AND v_num BETWEEN f.numero_ini AND f.numero_fim
     ORDER BY (f.numero_fim - f.numero_ini) ASC
     LIMIT 1;
    IF v_prefixo IS NOT NULL THEN RETURN v_prefixo; END IF;

    -- 2) Faixa exata em naps (KMZ)
    SELECT n.prefixo_nap INTO v_prefixo
      FROM public.naps n
     WHERE (public.normalize_street(n.logradouro_base) = v_rua_norm
            OR EXISTS (
              SELECT 1 FROM unnest(coalesce(n.logradouros, ARRAY[]::text[])) l
               WHERE public.normalize_street(l) = v_rua_norm
            ))
       AND n.num_min IS NOT NULL AND n.num_max IS NOT NULL
       AND v_num BETWEEN n.num_min AND n.num_max
     ORDER BY (n.num_max - n.num_min) ASC
     LIMIT 1;
    IF v_prefixo IS NOT NULL THEN RETURN v_prefixo; END IF;

    -- 3) Proximidade em naps (mesma rua exata)
    SELECT n.prefixo_nap INTO v_prefixo
      FROM public.naps n
     WHERE (public.normalize_street(n.logradouro_base) = v_rua_norm
            OR EXISTS (
              SELECT 1 FROM unnest(coalesce(n.logradouros, ARRAY[]::text[])) l
               WHERE public.normalize_street(l) = v_rua_norm
            ))
     ORDER BY LEAST(
       abs(v_num - coalesce(n.num_min, v_num)),
       abs(v_num - coalesce(n.num_max, v_num))
     ) ASC
     LIMIT 1;
    IF v_prefixo IS NOT NULL THEN RETURN v_prefixo; END IF;
  ELSE
    SELECT f.prefixo_nap INTO v_prefixo
      FROM public.nap_faixa_numeracao f
     WHERE public.normalize_street(f.rua) = v_rua_norm
     ORDER BY (f.numero_fim - f.numero_ini) ASC
     LIMIT 1;
    IF v_prefixo IS NOT NULL THEN RETURN v_prefixo; END IF;

    SELECT n.prefixo_nap INTO v_prefixo
      FROM public.naps n
     WHERE public.normalize_street(n.logradouro_base) = v_rua_norm
        OR EXISTS (
          SELECT 1 FROM unnest(coalesce(n.logradouros, ARRAY[]::text[])) l
           WHERE public.normalize_street(l) = v_rua_norm
        )
     LIMIT 1;
    IF v_prefixo IS NOT NULL THEN RETURN v_prefixo; END IF;
  END IF;

  -- 4) Fallback antigo: proximidade priorizando vaga em nap_faixa_numeracao
  IF v_num IS NOT NULL THEN
    WITH candidates AS (
      SELECT f.prefixo_nap,
             LEAST(abs(v_num - f.numero_ini), abs(v_num - f.numero_fim)) AS distancia
        FROM public.nap_faixa_numeracao f
       WHERE public.normalize_street(f.rua) = v_rua_norm
    ),
    agg AS (
      SELECT c.prefixo_nap, MIN(c.distancia) AS distancia FROM candidates c GROUP BY c.prefixo_nap
    ),
    com_capacidade AS (
      SELECT a.prefixo_nap, a.distancia, cn.capacidade_portas,
        (SELECT count(*) FROM public.clientes_ixc ci
          WHERE ci.prefixo_nap = a.prefixo_nap AND ci.status_internet = 'A') AS ocupados
      FROM agg a
      LEFT JOIN public.caixas_nap cn ON cn.prefixo_login = a.prefixo_nap
    )
    SELECT prefixo_nap INTO v_prefixo
      FROM com_capacidade
     ORDER BY (coalesce(capacidade_portas, 0) - ocupados) DESC NULLS LAST, distancia ASC
     LIMIT 1;
    IF v_prefixo IS NOT NULL THEN RETURN v_prefixo; END IF;
  END IF;

  -- 5) NOVO: fuzzy match (pg_trgm) — captura typos e variações de artigos
  -- Considera tanto logradouro_base quanto logradouros[]; exige similarity >= 0.65.
  -- Se tem número, prefere faixa que contém o número; senão, maior similaridade.
  WITH cand AS (
    SELECT n.prefixo_nap,
           n.num_min, n.num_max,
           GREATEST(
             public.similarity(public.normalize_street(n.logradouro_base), v_rua_norm),
             COALESCE((
               SELECT MAX(public.similarity(public.normalize_street(l), v_rua_norm))
                 FROM unnest(coalesce(n.logradouros, ARRAY[]::text[])) l
             ), 0)
           ) AS sim
      FROM public.naps n
     WHERE n.logradouro_base IS NOT NULL OR n.logradouros IS NOT NULL
  ),
  filt AS (
    SELECT * FROM cand WHERE sim >= 0.65
  )
  SELECT prefixo_nap INTO v_prefixo
    FROM filt
   ORDER BY
     -- prioriza quando o número cai na faixa
     (CASE WHEN v_num IS NOT NULL AND num_min IS NOT NULL AND num_max IS NOT NULL
                AND v_num BETWEEN num_min AND num_max THEN 0 ELSE 1 END) ASC,
     sim DESC,
     -- desempate por proximidade do número
     (CASE WHEN v_num IS NOT NULL THEN LEAST(
        abs(v_num - coalesce(num_min, v_num)),
        abs(v_num - coalesce(num_max, v_num))
     ) ELSE 0 END) ASC
   LIMIT 1;

  RETURN v_prefixo;
END;
$function$;