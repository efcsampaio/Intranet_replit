CREATE OR REPLACE FUNCTION public.apply_nap_kmz_to_naps()
RETURNS TABLE(naps_tipo_atualizado integer, naps_coords_atualizado integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tipo_count integer := 0;
  v_coord_count integer := 0;
BEGIN
  UPDATE public.naps n
  SET tipo_nap = k.tipo
  FROM public.nap_kmz k
  WHERE k.tipo IN ('ARG', 'DG')
    AND n.prefixo_nap = k.prefixo
    AND n.tipo_nap IS DISTINCT FROM k.tipo;

  GET DIAGNOSTICS v_tipo_count = ROW_COUNT;

  UPDATE public.naps n
  SET
    lat = k.lat,
    lng = k.lng,
    tipo_nap = COALESCE(n.tipo_nap, k.tipo)
  FROM public.nap_kmz k
  WHERE n.prefixo_nap = k.prefixo
    AND (
      (k.tipo = 'CA' AND (n.tipo_nap = 'CA' OR n.tipo_nap IS NULL))
      OR n.tipo_nap = k.tipo
    )
    AND (
      n.lat IS DISTINCT FROM k.lat
      OR n.lng IS DISTINCT FROM k.lng
    );

  GET DIAGNOSTICS v_coord_count = ROW_COUNT;

  RETURN QUERY SELECT v_tipo_count, v_coord_count;
END;
$$;