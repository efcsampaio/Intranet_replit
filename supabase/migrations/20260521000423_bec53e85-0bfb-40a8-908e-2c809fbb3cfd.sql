
-- Adiciona endereço e NAP sugerida ao installation_contacts
ALTER TABLE public.installation_contacts
  ADD COLUMN IF NOT EXISTS endereco text,
  ADD COLUMN IF NOT EXISTS numero text,
  ADD COLUMN IF NOT EXISTS bairro text,
  ADD COLUMN IF NOT EXISTS prefixo_nap_sugerida text;

-- Função utilitária para normalizar nome de rua (lowercase, sem acentos, sem prefixos)
CREATE OR REPLACE FUNCTION public.normalize_street(p text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT regexp_replace(
    trim(translate(
      lower(coalesce(p, '')),
      'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
      'aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn'
    )),
    '^(rua|av\.?|avenida|tv\.?|travessa|al\.?|alameda|pra[cç]a|rod\.?|rodovia|estr\.?|estrada|r\.)\s+',
    ''
  );
$$;

-- Função que resolve a NAP a partir de rua + número
CREATE OR REPLACE FUNCTION public.resolve_nap_prefixo(p_rua text, p_numero text)
RETURNS text
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  WITH n AS (
    SELECT NULLIF(regexp_replace(coalesce(p_numero, ''), '\D', '', 'g'), '')::int AS num,
           public.normalize_street(p_rua) AS rua_norm
  )
  SELECT f.prefixo_nap
    FROM public.nap_faixa_numeracao f, n
   WHERE n.rua_norm <> ''
     AND public.normalize_street(f.rua) = n.rua_norm
     AND (n.num IS NULL OR n.num BETWEEN f.numero_ini AND f.numero_fim)
   ORDER BY (f.numero_fim - f.numero_ini) ASC
   LIMIT 1;
$$;

CREATE INDEX IF NOT EXISTS idx_nap_faixa_rua_norm
  ON public.nap_faixa_numeracao ((public.normalize_street(rua)));
