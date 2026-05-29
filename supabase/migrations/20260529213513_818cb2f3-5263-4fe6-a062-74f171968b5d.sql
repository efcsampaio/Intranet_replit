CREATE TABLE public.k2cob_contratos_alvo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ixc_contract_id text NOT NULL UNIQUE,
  ixc_client_id text NOT NULL,
  client_name text,
  phone text,
  city text,
  plano text,
  plano_valor numeric(12,2),
  status_internet text NOT NULL, -- 'CA' = bloqueio auto, 'FA' = em atraso
  status_label text NOT NULL,    -- 'bloqueio_auto' | 'em_atraso'
  dias_atraso integer,
  valor_em_aberto numeric(12,2),
  titulos_em_aberto integer,
  vencimento_mais_antigo date,
  data_ativacao date,
  raw jsonb,
  snapshot_em timestamp with time zone NOT NULL DEFAULT now(),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone NOT NULL DEFAULT now()
);

GRANT SELECT ON public.k2cob_contratos_alvo TO authenticated;
GRANT ALL ON public.k2cob_contratos_alvo TO service_role;

ALTER TABLE public.k2cob_contratos_alvo ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Cobranca/admin read k2cob_contratos_alvo"
  ON public.k2cob_contratos_alvo
  FOR SELECT
  TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'cobranca'::app_role));

CREATE POLICY "Admin manage k2cob_contratos_alvo"
  ON public.k2cob_contratos_alvo
  FOR ALL
  TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE INDEX idx_k2cob_alvo_status ON public.k2cob_contratos_alvo (status_label);
CREATE INDEX idx_k2cob_alvo_dias ON public.k2cob_contratos_alvo (dias_atraso DESC NULLS LAST);
CREATE INDEX idx_k2cob_alvo_valor ON public.k2cob_contratos_alvo (valor_em_aberto DESC NULLS LAST);
CREATE INDEX idx_k2cob_alvo_snapshot ON public.k2cob_contratos_alvo (snapshot_em DESC);

CREATE TRIGGER trg_k2cob_alvo_updated
  BEFORE UPDATE ON public.k2cob_contratos_alvo
  FOR EACH ROW
  EXECUTE FUNCTION public.update_updated_at_column();

-- Tabela de runs (auditoria do sync)
CREATE TABLE public.k2cob_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  iniciado_em timestamp with time zone NOT NULL DEFAULT now(),
  finalizado_em timestamp with time zone,
  ok boolean,
  total_alvos integer,
  inseridos integer,
  atualizados integer,
  removidos integer,
  erro text,
  detalhes jsonb
);

GRANT SELECT ON public.k2cob_sync_runs TO authenticated;
GRANT ALL ON public.k2cob_sync_runs TO service_role;

ALTER TABLE public.k2cob_sync_runs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Cobranca/admin read k2cob_sync_runs"
  ON public.k2cob_sync_runs
  FOR SELECT
  TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'cobranca'::app_role));