
ALTER TABLE public.atlas_campaigns
  ADD COLUMN IF NOT EXISTS pilot_mode boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pilot_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS pilot_confirmed_by uuid,
  ADD COLUMN IF NOT EXISTS batch_size integer NOT NULL DEFAULT 25,
  ADD COLUMN IF NOT EXISTS batch_interval_minutes integer NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS max_leads integer NOT NULL DEFAULT 200,
  ADD COLUMN IF NOT EXISTS auto_pause_reason text,
  ADD COLUMN IF NOT EXISTS paused_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_batch_at timestamptz,
  ADD COLUMN IF NOT EXISTS pilot_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS pilot_finished_at timestamptz;

CREATE OR REPLACE FUNCTION public.atlas_campaign_enforce_pilot_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  lead_count integer;
BEGIN
  IF NEW.pilot_mode = true THEN
    SELECT count(*) INTO lead_count FROM public.atlas_campaign_leads WHERE campaign_id = NEW.id;
    IF lead_count > NEW.max_leads THEN
      RAISE EXCEPTION 'Piloto limitado a % leads (atual: %)', NEW.max_leads, lead_count;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_atlas_campaign_pilot_limit ON public.atlas_campaigns;
CREATE TRIGGER trg_atlas_campaign_pilot_limit
  BEFORE INSERT OR UPDATE OF pilot_mode, max_leads ON public.atlas_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.atlas_campaign_enforce_pilot_limit();
