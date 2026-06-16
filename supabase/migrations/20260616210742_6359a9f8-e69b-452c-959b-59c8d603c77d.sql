CREATE INDEX IF NOT EXISTS idx_k2cob_conv_closed_month
ON public.k2cob_conversations (closed_at DESC)
WHERE status = 'encerrada' AND closed_at IS NOT NULL;