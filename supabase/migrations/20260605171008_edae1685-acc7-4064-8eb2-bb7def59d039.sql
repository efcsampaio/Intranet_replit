ALTER TABLE public.k2cob_conversations ADD COLUMN IF NOT EXISTS origem text;
CREATE INDEX IF NOT EXISTS idx_k2cob_conv_origem ON public.k2cob_conversations(origem) WHERE origem IS NOT NULL;