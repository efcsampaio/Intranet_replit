UPDATE public.naps n
SET lat = g.latitude, lng = g.longitude
FROM public.nap_geocode g
WHERE n.prefixo_nap = g.prefixo_nap
  AND g.latitude IS NOT NULL
  AND g.longitude IS NOT NULL
  AND (n.lat IS NULL OR n.lng IS NULL);