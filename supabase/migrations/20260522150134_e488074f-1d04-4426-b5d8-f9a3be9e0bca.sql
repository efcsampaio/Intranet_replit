-- Trocar unicidade de numero_caixa para prefixo_login na tabela caixas_nap
ALTER TABLE public.caixas_nap DROP CONSTRAINT IF EXISTS caixas_nap_numero_caixa_key;
DROP INDEX IF EXISTS public.caixas_nap_numero_caixa_key;

-- Garantir unicidade no prefixo_login (identificador real da caixa física)
CREATE UNIQUE INDEX IF NOT EXISTS caixas_nap_prefixo_login_key
  ON public.caixas_nap (prefixo_login);

-- Manter índice de busca por numero_caixa (não-único) para performance
CREATE INDEX IF NOT EXISTS idx_caixas_nap_numero_caixa
  ON public.caixas_nap (numero_caixa);