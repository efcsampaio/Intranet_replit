REVOKE ALL ON FUNCTION public.apply_nap_kmz_to_naps() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.apply_nap_kmz_to_naps() FROM anon;
REVOKE ALL ON FUNCTION public.apply_nap_kmz_to_naps() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.apply_nap_kmz_to_naps() TO service_role;