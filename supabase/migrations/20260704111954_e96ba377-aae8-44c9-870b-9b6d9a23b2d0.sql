REVOKE ALL ON FUNCTION public.k2cob_analytics_mensal(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.k2cob_analytics_mensal(integer) FROM anon;
GRANT EXECUTE ON FUNCTION public.k2cob_analytics_mensal(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.k2cob_analytics_mensal(integer) TO service_role;