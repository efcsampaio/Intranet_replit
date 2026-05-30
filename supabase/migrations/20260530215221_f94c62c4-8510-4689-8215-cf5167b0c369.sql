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

  IF v_num IS NOT NULL THEN
    SELECT f.prefixo_nap INTO v_prefixo
      FROM public.nap_faixa_numeracao f
     WHERE public.normalize_street(f.rua) = v_rua_norm
       AND v_num BETWEEN f.numero_ini AND f.numero_fim
     ORDER BY (f.numero_fim - f.numero_ini) ASC
     LIMIT 1;
    IF v_prefixo IS NOT NULL THEN RETURN v_prefixo; END IF;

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

  -- Fuzzy fallback (pg_trgm), threshold 0.5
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
    SELECT * FROM cand WHERE sim >= 0.5
  )
  SELECT prefixo_nap INTO v_prefixo
    FROM filt
   ORDER BY
     (CASE WHEN v_num IS NOT NULL AND num_min IS NOT NULL AND num_max IS NOT NULL
                AND v_num BETWEEN num_min AND num_max THEN 0 ELSE 1 END) ASC,
     sim DESC,
     (CASE WHEN v_num IS NOT NULL THEN LEAST(
        abs(v_num - coalesce(num_min, v_num)),
        abs(v_num - coalesce(num_max, v_num))
     ) ELSE 0 END) ASC
   LIMIT 1;

  RETURN v_prefixo;
END;
$function$;