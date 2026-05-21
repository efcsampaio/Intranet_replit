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

  -- 1) Exact range match (smallest range wins)
  IF v_num IS NOT NULL THEN
    SELECT f.prefixo_nap INTO v_prefixo
      FROM public.nap_faixa_numeracao f
     WHERE public.normalize_street(f.rua) = v_rua_norm
       AND v_num BETWEEN f.numero_ini AND f.numero_fim
     ORDER BY (f.numero_fim - f.numero_ini) ASC
     LIMIT 1;

    IF v_prefixo IS NOT NULL THEN
      RETURN v_prefixo;
    END IF;
  ELSE
    -- No number provided: keep prior behavior (any range on the street)
    SELECT f.prefixo_nap INTO v_prefixo
      FROM public.nap_faixa_numeracao f
     WHERE public.normalize_street(f.rua) = v_rua_norm
     ORDER BY (f.numero_fim - f.numero_ini) ASC
     LIMIT 1;
    RETURN v_prefixo;
  END IF;

  -- 2) Fallback: nearest range on same street, preferring NAPs with available capacity
  WITH candidates AS (
    SELECT
      f.prefixo_nap,
      LEAST(abs(v_num - f.numero_ini), abs(v_num - f.numero_fim)) AS distancia
    FROM public.nap_faixa_numeracao f
    WHERE public.normalize_street(f.rua) = v_rua_norm
  ),
  agg AS (
    SELECT
      c.prefixo_nap,
      MIN(c.distancia) AS distancia
    FROM candidates c
    GROUP BY c.prefixo_nap
  ),
  com_capacidade AS (
    SELECT
      a.prefixo_nap,
      a.distancia,
      cn.capacidade_portas,
      (
        SELECT count(*)
          FROM public.clientes_ixc ci
         WHERE ci.prefixo_nap = a.prefixo_nap
           AND ci.status_internet = 'A'
      ) AS ocupados
    FROM agg a
    LEFT JOIN public.caixas_nap cn
      ON cn.prefixo_login = a.prefixo_nap
  )
  SELECT prefixo_nap INTO v_prefixo
    FROM com_capacidade
   ORDER BY
     -- NAPs com vaga (ou sem capacidade definida) primeiro
     CASE
       WHEN capacidade_portas IS NULL THEN 1
       WHEN ocupados < capacidade_portas THEN 0
       ELSE 2
     END,
     distancia ASC
   LIMIT 1;

  RETURN v_prefixo;
END;
$function$;