ALTER TABLE public.financeiro_projecoes
  ADD COLUMN IF NOT EXISTS projecao_filial_1 numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS projecao_filial_9 numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS projecao_filial_10 numeric NOT NULL DEFAULT 0;