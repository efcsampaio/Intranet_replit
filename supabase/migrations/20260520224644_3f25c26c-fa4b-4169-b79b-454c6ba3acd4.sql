-- Reestrutura clientes_ixc: 1 linha por CONTRATO (id_contrato), não mais por cliente.
-- Isso permite refletir os ~23k+ contratos ativos do IXC (clientes com múltiplos
-- contratos hoje eram sobrescritos, sobrando ~16k linhas).

-- 1) Remove PK atual (em id_cliente)
ALTER TABLE public.clientes_ixc DROP CONSTRAINT IF EXISTS clientes_ixc_pkey;

-- 2) Limpa a tabela: o próximo sync vai repopular a partir do IXC
TRUNCATE TABLE public.clientes_ixc;

-- 3) Garante id_contrato NOT NULL e cria nova PK por contrato
ALTER TABLE public.clientes_ixc ALTER COLUMN id_contrato SET NOT NULL;
ALTER TABLE public.clientes_ixc ADD CONSTRAINT clientes_ixc_pkey PRIMARY KEY (id_contrato);

-- 4) Índice em id_cliente (deixa de ser único mas continua útil para joins/filtros)
CREATE INDEX IF NOT EXISTS idx_clientes_ixc_id_cliente ON public.clientes_ixc (id_cliente);