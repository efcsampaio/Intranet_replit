
UPDATE public.profiles
SET extra_sidebar_items = (
  SELECT ARRAY(
    SELECT DISTINCT unnest(coalesce(extra_sidebar_items, ARRAY[]::text[]) || ARRAY['atlas'])
  )
)
WHERE lower(email) = 'edson@k2network.com.br';
