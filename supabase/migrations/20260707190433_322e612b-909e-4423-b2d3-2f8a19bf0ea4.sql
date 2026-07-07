
ALTER TABLE public.atlas_opportunities
  ALTER COLUMN nap_id TYPE TEXT USING nap_id::text;
