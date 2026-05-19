CREATE TABLE IF NOT EXISTS public.nap_geocode (
  prefixo_nap TEXT PRIMARY KEY,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  endereco_usado TEXT,
  fonte TEXT DEFAULT 'nominatim',
  geocodificado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.nap_geocode ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage nap_geocode"
ON public.nap_geocode
FOR ALL
TO authenticated
USING (has_role(auth.uid(), 'admin'::app_role))
WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Authenticated can read nap_geocode"
ON public.nap_geocode
FOR SELECT
TO authenticated
USING (true);

CREATE OR REPLACE VIEW public.nap_coords WITH (security_invoker = true) AS
SELECT
  prefixo_nap,
  latitude::float8  AS lat,
  longitude::float8 AS lng,
  1::int            AS clientes_geo
FROM public.nap_geocode
WHERE latitude IS NOT NULL
  AND longitude IS NOT NULL;