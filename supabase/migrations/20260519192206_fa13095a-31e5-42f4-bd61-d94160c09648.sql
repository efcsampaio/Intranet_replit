CREATE OR REPLACE VIEW public.nap_coords
WITH (security_invoker = true) AS
SELECT
  c.prefixo_nap,
  AVG(g.latitude)::float AS lat,
  AVG(g.longitude)::float AS lng,
  COUNT(*)::int AS clientes_geo
FROM public.clientes_ixc c
JOIN public.clientes_geolocalizacao g ON g.id_cliente = c.id_cliente
WHERE c.prefixo_nap IS NOT NULL
  AND c.status_internet = 'A'
  AND g.latitude IS NOT NULL
  AND g.longitude IS NOT NULL
GROUP BY c.prefixo_nap;