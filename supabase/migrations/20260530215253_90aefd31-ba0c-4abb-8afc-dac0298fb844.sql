UPDATE public.installation_contacts
SET prefixo_nap_sugerida = public.resolve_nap_prefixo(
  CASE WHEN endereco IS NOT NULL
       THEN trim(split_part(split_part(endereco, ' - ', -1), ',', 1))
       ELSE NULL END,
  numero
)
WHERE prefixo_nap_sugerida IS NULL
  AND endereco IS NOT NULL
  AND scheduled_at >= now() - interval '1 day';