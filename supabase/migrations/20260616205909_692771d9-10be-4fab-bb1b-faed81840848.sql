CREATE OR REPLACE FUNCTION public.atualizar_descricoes_naps_if_stale()
RETURNS TABLE(executed boolean, rows_affected bigint)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_last_sync timestamptz;
  v_last_agg  timestamptz;
  v_count     bigint;
BEGIN
  SELECT MAX(sync_em)       INTO v_last_sync FROM public.clientes_ixc;
  SELECT MAX(atualizado_em) INTO v_last_agg  FROM public.naps;

  IF v_last_sync IS NULL OR (v_last_agg IS NOT NULL AND v_last_sync <= v_last_agg) THEN
    RETURN QUERY SELECT false, 0::bigint;
    RETURN;
  END IF;

  SELECT count(*) INTO v_count FROM public.atualizar_descricoes_naps();
  RETURN QUERY SELECT true, v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.atualizar_descricoes_naps_if_stale() TO service_role;