
-- Detecta canal via custom fields Origem/Mídia/Campanha/Anúncio; fallback whatsapp se houver telefone.
WITH cf AS (
  SELECT c.lead_id,
         c.phone_e164,
         lower(coalesce(string_agg(x.value, ' '), '')) AS hay
  FROM kommo_contacts c
  LEFT JOIN LATERAL (
    SELECT (cfv->'values'->0->>'value') AS value
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(c.raw->'custom_fields_values')='array'
           THEN c.raw->'custom_fields_values' ELSE '[]'::jsonb END
    ) cfv
    WHERE cfv->>'field_name' ~* 'origem|m[ií]dia|campanha|an[úu]ncio|source'
  ) x ON true
  GROUP BY c.lead_id, c.phone_e164
),
derived AS (
  SELECT lead_id,
         CASE
           WHEN hay ~ 'instagram|\yinsta\y' THEN 'instagram'
           WHEN hay ~ 'facebook|messenger|\yfb\y' THEN 'facebook'
           WHEN hay ~ 'whatsapp|\ywpp\y|\ywa\y' THEN 'whatsapp'
           WHEN phone_e164 IS NOT NULL THEN 'whatsapp'
           ELSE NULL
         END AS ch
  FROM cf
)
UPDATE kommo_opportunities o
SET channel = d.ch
FROM derived d
WHERE d.lead_id = o.lead_id
  AND d.ch IS NOT NULL
  AND (o.channel IS NULL OR o.channel = '');

WITH cf AS (
  SELECT c.lead_id,
         c.phone_e164,
         lower(coalesce(string_agg(x.value, ' '), '')) AS hay
  FROM kommo_contacts c
  LEFT JOIN LATERAL (
    SELECT (cfv->'values'->0->>'value') AS value
    FROM jsonb_array_elements(
      CASE WHEN jsonb_typeof(c.raw->'custom_fields_values')='array'
           THEN c.raw->'custom_fields_values' ELSE '[]'::jsonb END
    ) cfv
    WHERE cfv->>'field_name' ~* 'origem|m[ií]dia|campanha|an[úu]ncio|source'
  ) x ON true
  GROUP BY c.lead_id, c.phone_e164
),
derived AS (
  SELECT lead_id,
         CASE
           WHEN hay ~ 'instagram|\yinsta\y' THEN 'instagram'
           WHEN hay ~ 'facebook|messenger|\yfb\y' THEN 'facebook'
           WHEN hay ~ 'whatsapp|\ywpp\y|\ywa\y' THEN 'whatsapp'
           WHEN phone_e164 IS NOT NULL THEN 'whatsapp'
           ELSE NULL
         END AS ch
  FROM cf
)
UPDATE kommo_leads l
SET source = d.ch
FROM derived d
WHERE d.lead_id = l.id
  AND d.ch IS NOT NULL
  AND (l.source IS NULL OR l.source = '');
