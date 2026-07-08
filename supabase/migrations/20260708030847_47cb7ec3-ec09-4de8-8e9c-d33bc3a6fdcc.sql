
REVOKE ALL ON public.atlas_metrics_by_template FROM anon, authenticated;
REVOKE ALL ON public.atlas_metrics_by_horario FROM anon, authenticated;
REVOKE ALL ON public.atlas_metrics_by_tentativa FROM anon, authenticated;
GRANT SELECT ON public.atlas_metrics_by_template TO service_role;
GRANT SELECT ON public.atlas_metrics_by_horario TO service_role;
GRANT SELECT ON public.atlas_metrics_by_tentativa TO service_role;
