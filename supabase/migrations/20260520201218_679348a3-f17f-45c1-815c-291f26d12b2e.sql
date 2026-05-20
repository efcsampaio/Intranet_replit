DROP VIEW IF EXISTS public.nap_coords;
CREATE VIEW public.nap_coords AS
SELECT
  prefixo_nap,
  lat AS lat,
  lng AS lng,
  1 AS clientes_geo
FROM public.naps
WHERE lat IS NOT NULL
  AND lng IS NOT NULL
  AND lat BETWEEN -23.85 AND -23.60
  AND lng BETWEEN -46.70 AND -46.40;