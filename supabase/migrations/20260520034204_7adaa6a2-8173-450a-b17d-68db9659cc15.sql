
ALTER TABLE public.nap_kmz ADD COLUMN IF NOT EXISTS prefixo_nap text;

UPDATE public.nap_kmz
SET prefixo_nap = CASE tipo
  WHEN 'CA'  THEN regexp_replace(nome_kmz, '^CA_', '')
  WHEN 'ARG' THEN nome_kmz
  WHEN 'DG'  THEN nome_kmz
  ELSE nome_kmz
END
WHERE prefixo_nap IS NULL;

CREATE INDEX IF NOT EXISTS idx_nap_kmz_prefixo_nap ON public.nap_kmz(prefixo_nap);

ALTER TABLE public.naps ADD COLUMN IF NOT EXISTS nome_exibido text;

UPDATE public.naps
SET nome_exibido = 'NAP ' || prefixo_nap
WHERE nome_exibido IS NULL;
