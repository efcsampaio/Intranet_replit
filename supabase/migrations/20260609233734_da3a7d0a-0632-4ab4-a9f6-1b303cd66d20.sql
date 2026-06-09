
-- Enum para status da negociação de renovação
DO $$ BEGIN
  CREATE TYPE public.renovacao_status_negociacao AS ENUM (
    'pendente',
    'em_negociacao',
    'renovado',
    'recusou_renovar',
    'perdido'
  );
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- Enum para bucket de vencimento (calculado pela edge function)
DO $$ BEGIN
  CREATE TYPE public.renovacao_bucket AS ENUM (
    'vencido',
    'vence_30d',
    'vence_60d',
    'vence_90d',
    'acima_90d',
    'sem_vencimento'
  );
EXCEPTION WHEN duplicate_object THEN null; END $$;

-- Tabela principal: espelho dos contratos do IXC
CREATE TABLE IF NOT EXISTS public.contratos_renovacao (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  -- Identificação IXC
  ixc_contrato_id TEXT NOT NULL UNIQUE,
  ixc_cliente_id TEXT,
  id_filial TEXT,

  -- Dados do cliente (denormalizados para evitar JOINs caros em listagens)
  cliente_nome TEXT,
  cliente_telefone TEXT,
  cliente_cidade TEXT,
  cliente_bairro TEXT,
  cliente_endereco TEXT,
  cliente_cpf_cnpj TEXT,

  -- Dados do contrato
  plano_nome TEXT,
  valor_mensal NUMERIC(12,2),
  data_assinatura DATE,
  data_ativacao DATE,
  data_expiracao DATE,
  data_renovacao_ixc DATE,
  fidelidade_meses INTEGER,
  renovacao_automatica BOOLEAN DEFAULT false,
  status_contrato TEXT,
  status_internet TEXT,

  -- Derivados (calculados na sync)
  data_renovacao_efetiva DATE,
  dias_para_vencer INTEGER,
  bucket_vencimento public.renovacao_bucket,

  -- Operação interna
  status_negociacao public.renovacao_status_negociacao NOT NULL DEFAULT 'pendente',
  ultimo_contato_at TIMESTAMPTZ,
  responsavel_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  observacoes TEXT,

  -- Auditoria
  ixc_ultima_atualizacao TIMESTAMPTZ,
  raw_ixc JSONB,
  synced_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Índices para queries frequentes
CREATE INDEX IF NOT EXISTS idx_renovacao_data_efetiva
  ON public.contratos_renovacao (data_renovacao_efetiva);
CREATE INDEX IF NOT EXISTS idx_renovacao_bucket
  ON public.contratos_renovacao (bucket_vencimento);
CREATE INDEX IF NOT EXISTS idx_renovacao_status_neg
  ON public.contratos_renovacao (status_negociacao);
CREATE INDEX IF NOT EXISTS idx_renovacao_telefone
  ON public.contratos_renovacao (cliente_telefone);
CREATE INDEX IF NOT EXISTS idx_renovacao_ixc_cliente
  ON public.contratos_renovacao (ixc_cliente_id);
CREATE INDEX IF NOT EXISTS idx_renovacao_ultima_atualizacao
  ON public.contratos_renovacao (ixc_ultima_atualizacao);
CREATE INDEX IF NOT EXISTS idx_renovacao_cidade
  ON public.contratos_renovacao (cliente_cidade);
CREATE INDEX IF NOT EXISTS idx_renovacao_plano
  ON public.contratos_renovacao (plano_nome);

-- Trigger updated_at (função já existe no projeto)
DROP TRIGGER IF EXISTS trg_contratos_renovacao_updated_at ON public.contratos_renovacao;
CREATE TRIGGER trg_contratos_renovacao_updated_at
  BEFORE UPDATE ON public.contratos_renovacao
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- GRANTS (obrigatórios — RLS sozinho não basta no PostgREST)
GRANT SELECT, UPDATE ON public.contratos_renovacao TO authenticated;
GRANT ALL ON public.contratos_renovacao TO service_role;

-- RLS
ALTER TABLE public.contratos_renovacao ENABLE ROW LEVEL SECURITY;

-- Leitura: admin, cobranca, comercial
CREATE POLICY "renovacao_select_authorized"
  ON public.contratos_renovacao
  FOR SELECT
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'cobranca'::app_role)
    OR public.has_role(auth.uid(), 'comercial'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
  );

-- Atualização (apenas campos operacionais — sync usa service_role e bypassa RLS):
-- política permite update para os mesmos papéis; restrição de colunas pode ser
-- feita futuramente via trigger se necessário.
CREATE POLICY "renovacao_update_authorized"
  ON public.contratos_renovacao
  FOR UPDATE
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'cobranca'::app_role)
    OR public.has_role(auth.uid(), 'comercial'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'admin'::app_role)
    OR public.has_role(auth.uid(), 'cobranca'::app_role)
    OR public.has_role(auth.uid(), 'comercial'::app_role)
    OR public.has_role(auth.uid(), 'supervisor'::app_role)
  );

-- INSERT/DELETE bloqueados para authenticated; só service_role (sync) escreve novos registros.
