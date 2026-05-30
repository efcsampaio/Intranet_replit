CREATE OR REPLACE FUNCTION public.normalize_street(p text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public'
AS $function$
  WITH base AS (
    SELECT trim(translate(
      lower(coalesce(p, '')),
      'áàâãäéèêëíìîïóòôõöúùûüçñÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑ',
      'aaaaaeeeeiiiiooooouuuucnaaaaaeeeeiiiiooooouuuucn'
    )) AS t
  ),
  sem_tipo AS (
    SELECT regexp_replace(
      t,
      '^(rua|av\.?|avenida|tv\.?|travessa|al\.?|alameda|pra[cç]a|rod\.?|rodovia|estr\.?|estrada|r\.|viela|servidao|servidão|largo)\s+',
      ''
    ) AS t FROM base
  ),
  sem_sufixo AS (
    SELECT regexp_replace(
      t,
      '\s+(lot\s+n\s+cidade|loteamento|nova\s+cidade|n\s+cidade|cidade|jardim|jd|vila|vl|parque|pq|conjunto|cj|residencial|res|lot)(\s|$)',
      ' ',
      'gi'
    ) AS t FROM sem_tipo
  ),
  sem_artigos AS (
    SELECT regexp_replace(t, '\m(do|da|dos|das|de)\M', '', 'gi') AS t FROM sem_sufixo
  )
  SELECT trim(regexp_replace(t, '\s+', ' ', 'g')) FROM sem_artigos;
$function$;