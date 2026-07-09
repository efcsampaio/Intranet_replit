
UPDATE public.atlas_wa_templates
SET language = 'pt'
WHERE meta_name = 'd__empresa_da_regio';

UPDATE public.atlas_campaign_leads l
SET status = 'pending', current_stage = 'selecionado', fail_reason = NULL
FROM public.atlas_campaigns c
WHERE l.campaign_id = c.id
  AND c.source = 'piloto_jardim_silvina'
  AND l.current_stage = 'falha'
  AND (l.fail_reason ILIKE '%132001%' OR l.fail_reason ILIKE '%132000%' OR l.fail_reason ILIKE '%does not exist%' OR l.fail_reason ILIKE '%Number of parameters%');
