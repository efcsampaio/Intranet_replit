ALTER TABLE public.financeiro_projecoes
ADD COLUMN IF NOT EXISTS projecao_gastos numeric NOT NULL DEFAULT 1300000,
ADD COLUMN IF NOT EXISTS projecao_cancelamentos numeric NOT NULL DEFAULT 500;