-- Prioriza lat/lng do KMZ (naps.lat/lng) sobre o geocode Nominatim (nap_geocode.latitude/longitude),
-- que gerou coords erradas para ~16% das NAPs por usar endereço-texto genérico.
-- WHERE alargado: qualquer NAP com coord em qualquer das duas fontes entra na view.
CREATE OR REPLACE VIEW public.nap_commercial AS
SELECT
    n.prefixo_nap,
    COALESCE(n.nome_exibido, n.prefixo_nap) AS nome_exibido,
    n.bairro_base AS bairro,
    COALESCE(n.lat, g.latitude)  AS lat,
    COALESCE(n.lng, g.longitude) AS lng,
    COALESCE(o.capacidade, 16) AS capacidade,
    COALESCE(o.total_ativos, 0::bigint)::integer AS ocupados,
    GREATEST(COALESCE(o.capacidade, 16) - COALESCE(o.total_ativos, 0::bigint)::integer, 0) AS livres,
    CASE
        WHEN COALESCE(o.capacidade, 0) > 0
          THEN round(COALESCE(o.total_ativos, 0::bigint)::numeric / o.capacidade::numeric * 100::numeric, 1)
        ELSE NULL::numeric
    END AS ocupacao_pct,
    COALESCE(o.cancelados_ultimo_ano, 0::bigint)::integer AS cancelados_prox_12m,
    n.atualizado_em AS updated_at
FROM naps n
LEFT JOIN nap_geocode  g ON g.prefixo_nap  = n.prefixo_nap
LEFT JOIN nap_ocupacao o ON o.numero_nap    = n.prefixo_nap
WHERE COALESCE(n.lat, g.latitude) IS NOT NULL
  AND COALESCE(n.lng, g.longitude) IS NOT NULL;

-- Preserva security_invoker=false (regra do projeto — non-admins precisam ver o mapa).
ALTER VIEW public.nap_commercial SET (security_invoker = false);
GRANT SELECT ON public.nap_commercial TO authenticated;