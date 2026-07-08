
CREATE OR REPLACE FUNCTION public.atlas_intelligence_refresh_views()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  REFRESH MATERIALIZED VIEW public.atlas_metrics_by_template;
  REFRESH MATERIALIZED VIEW public.atlas_metrics_by_horario;
  REFRESH MATERIALIZED VIEW public.atlas_metrics_by_tentativa;
END;
$$;

REVOKE ALL ON FUNCTION public.atlas_intelligence_refresh_views() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.atlas_intelligence_refresh_views() TO service_role;
