ALTER TABLE public.ixc_enriquecer ADD COLUMN IF NOT EXISTS status_cliente text;
CREATE INDEX IF NOT EXISTS idx_ixc_enriquecer_status_cliente ON public.ixc_enriquecer (status_cliente);