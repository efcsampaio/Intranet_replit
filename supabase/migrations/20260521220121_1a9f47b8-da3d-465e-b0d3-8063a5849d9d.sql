
-- 1) Antes de inserir/atualizar uma caixa_nap sem coordenadas, busca em naps
CREATE OR REPLACE FUNCTION public.caixas_nap_fill_coords()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.latitude IS NULL OR NEW.longitude IS NULL THEN
    SELECT n.lat, n.lng INTO NEW.latitude, NEW.longitude
    FROM public.naps n
    WHERE n.prefixo_nap = NEW.prefixo_login
      AND n.lat IS NOT NULL AND n.lng IS NOT NULL
    LIMIT 1;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_caixas_nap_fill_coords ON public.caixas_nap;
CREATE TRIGGER trg_caixas_nap_fill_coords
BEFORE INSERT OR UPDATE OF prefixo_login ON public.caixas_nap
FOR EACH ROW EXECUTE FUNCTION public.caixas_nap_fill_coords();

-- 2) Quando uma NAP é inserida/atualizada, propaga lat/lng para caixas_nap
CREATE OR REPLACE FUNCTION public.naps_propagate_coords()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.lat IS NOT NULL AND NEW.lng IS NOT NULL THEN
    UPDATE public.caixas_nap c
    SET latitude = NEW.lat,
        longitude = NEW.lng,
        atualizado_em = now(),
        atualizado_por = COALESCE(c.atualizado_por, 'sync-naps')
    WHERE c.prefixo_login = NEW.prefixo_nap
      AND (c.latitude IS NULL OR c.longitude IS NULL
           OR c.latitude::numeric <> NEW.lat::numeric
           OR c.longitude::numeric <> NEW.lng::numeric);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_naps_propagate_coords ON public.naps;
CREATE TRIGGER trg_naps_propagate_coords
AFTER INSERT OR UPDATE OF lat, lng ON public.naps
FOR EACH ROW EXECUTE FUNCTION public.naps_propagate_coords();
