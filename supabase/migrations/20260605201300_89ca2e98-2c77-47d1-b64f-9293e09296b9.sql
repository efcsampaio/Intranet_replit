CREATE OR REPLACE FUNCTION public.k2cob_bucket_key(p_status text, p_dias integer)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $function$
  SELECT CASE
    WHEN p_status = 'bloqueio_auto' THEN
      CASE
        WHEN COALESCE(p_dias, 0) > 90 THEN 'bloq_mais_60'
        WHEN p_dias >= 61 THEN 'bloq_31_60'
        WHEN p_dias >= 51 THEN 'bloq_21_30'
        WHEN p_dias >= 41 THEN 'bloq_11_20'
        ELSE 'bloq_ate_10'
      END
    WHEN p_status = 'em_atraso' THEN
      CASE WHEN COALESCE(p_dias, 0) >= 7 THEN 'atr_7_10' ELSE 'atr_ate_7' END
    ELSE NULL
  END
$function$;