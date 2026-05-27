
-- 1) Preenche naps.lat/lng para CTO_0NNN usando CA_NNN do KMZ
UPDATE public.naps n
SET lat = k.lat, lng = k.lng
FROM public.nap_kmz k
WHERE n.prefixo_nap LIKE 'CTO_0%'
  AND (n.lat IS NULL OR n.lng IS NULL)
  AND k.tipo = 'CA'
  AND k.prefixo_nap = regexp_replace(n.prefixo_nap, '^CTO_0*', '');

-- 2) Registra em nap_geocode (para a auditoria/filtros usarem)
INSERT INTO public.nap_geocode (prefixo_nap, latitude, longitude, endereco_usado, fonte, geocodificado_em)
SELECT n.prefixo_nap, k.lat, k.lng, 'KMZ ' || k.nome_kmz, 'kmz_cto0', now()
FROM public.naps n
JOIN public.nap_kmz k
  ON k.tipo = 'CA' AND k.prefixo_nap = regexp_replace(n.prefixo_nap, '^CTO_0*', '')
WHERE n.prefixo_nap LIKE 'CTO_0%'
ON CONFLICT (prefixo_nap) DO UPDATE
SET latitude = COALESCE(public.nap_geocode.latitude, EXCLUDED.latitude),
    longitude = COALESCE(public.nap_geocode.longitude, EXCLUDED.longitude),
    endereco_usado = COALESCE(public.nap_geocode.endereco_usado, EXCLUDED.endereco_usado),
    geocodificado_em = now();
