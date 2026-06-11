ALTER TABLE public.k2cob_auto_dispatch_config
  ADD COLUMN IF NOT EXISTS cooldown_days integer NOT NULL DEFAULT 3;