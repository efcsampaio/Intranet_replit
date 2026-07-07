
ALTER TABLE public.atlas_opportunities DROP COLUMN campaign_id;
ALTER TABLE public.atlas_opportunities ADD COLUMN campaign_id UUID;
CREATE INDEX idx_atlas_opps_campaign ON public.atlas_opportunities(campaign_id);
