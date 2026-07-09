ALTER TABLE public.clientes_ixc ADD COLUMN IF NOT EXISTS cnpj_cpf text;
CREATE INDEX IF NOT EXISTS idx_clientes_ixc_cnpj_cpf ON public.clientes_ixc(cnpj_cpf) WHERE cnpj_cpf IS NOT NULL;