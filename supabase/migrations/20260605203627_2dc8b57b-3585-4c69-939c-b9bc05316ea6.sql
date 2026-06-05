REVOKE EXECUTE ON FUNCTION public.k2cob_funnel_30d() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.k2cob_funnel_30d() FROM anon;
GRANT EXECUTE ON FUNCTION public.k2cob_funnel_30d() TO authenticated;
GRANT EXECUTE ON FUNCTION public.k2cob_funnel_30d() TO service_role;