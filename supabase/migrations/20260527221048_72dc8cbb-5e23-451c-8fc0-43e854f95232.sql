CREATE OR REPLACE FUNCTION public.apply_nap_kmz_to_naps()
 RETURNS TABLE(naps_inseridas integer, naps_atualizadas integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_before bigint;
  v_after  bigint;
  v_updated integer;
BEGIN
  SELECT COUNT(*) INTO v_before FROM public.naps;

  WITH dedup AS (
    SELECT DISTINCT ON (k.prefixo_nap)
      k.prefixo_nap, k.tipo, k.nome_exibido, k.lat, k.lng
    FROM public.nap_kmz k
    WHERE k.prefixo_nap IS NOT NULL
    ORDER BY k.prefixo_nap, k.criado_em DESC NULLS LAST, k.id DESC
  ),
  up AS (
    INSERT INTO public.naps (prefixo_nap, tipo_nap, nome_exibido, lat, lng)
    SELECT prefixo_nap, tipo, nome_exibido, lat, lng FROM dedup
    ON CONFLICT (prefixo_nap) DO UPDATE
      SET lat           = EXCLUDED.lat,
          lng           = EXCLUDED.lng,
          tipo_nap      = EXCLUDED.tipo_nap,
          nome_exibido  = EXCLUDED.nome_exibido,
          atualizado_em = now()
    RETURNING xmax
  )
  SELECT COUNT(*) FILTER (WHERE xmax::text::bigint <> 0) INTO v_updated FROM up;

  SELECT COUNT(*) INTO v_after FROM public.naps;

  naps_inseridas   := (v_after - v_before)::int;
  naps_atualizadas := COALESCE(v_updated, 0);
  RETURN NEXT;
END;
$function$;