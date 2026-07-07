
-- Helper: reuse or create update_updated_at_column
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

-- 1) Table
CREATE TABLE public.atlas_opportunities (
  id BIGSERIAL PRIMARY KEY,
  nap_id BIGINT NOT NULL,
  campaign_id BIGINT,

  -- Lead
  cpf VARCHAR(11) NOT NULL,
  nome VARCHAR(255),
  idade INT,
  telefone VARCHAR(20),
  whatsapp VARCHAR(20),

  -- Address
  logradouro VARCHAR(255),
  numero VARCHAR(20),
  bairro VARCHAR(120),
  cidade VARCHAR(120),
  cep VARCHAR(8),

  -- Origem / qualidade
  origem VARCHAR(50),
  score INT,
  intent_score INT NOT NULL DEFAULT 0,
  expected_revenue NUMERIC(10,2),
  confidence INT,

  -- Funil
  status VARCHAR(50) NOT NULL DEFAULT 'NOVO'
    CHECK (status IN ('NOVO','EM_QUALIFICACAO_ELIS','QUALIFICADO_PARA_HANDOFF','INSTALACAO_AGENDADA','CLIENTE','PERDIDO','REABORDAR')),

  -- Automação / handoff
  automation_owner VARCHAR(50) DEFAULT 'ELIS',
  handoff_required BOOLEAN NOT NULL DEFAULT FALSE,
  handoff_owner_id UUID,
  handoff_at TIMESTAMPTZ,

  -- Tempo
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_status_change_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  first_contact_at TIMESTAMPTZ,
  last_contact_at TIMESTAMPTZ,
  converted_at TIMESTAMPTZ,

  -- Notas
  notes TEXT,
  reason_lost VARCHAR(255),

  -- Autoria
  created_by UUID,
  updated_by UUID,

  CONSTRAINT atlas_opportunities_nap_cpf_uniq UNIQUE (nap_id, cpf)
);

-- 2) GRANTS
GRANT SELECT, INSERT, UPDATE, DELETE ON public.atlas_opportunities TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.atlas_opportunities_id_seq TO authenticated;
GRANT ALL ON public.atlas_opportunities TO service_role;
GRANT ALL ON SEQUENCE public.atlas_opportunities_id_seq TO service_role;

-- 3) RLS
ALTER TABLE public.atlas_opportunities ENABLE ROW LEVEL SECURITY;

-- 4) Policies — acesso a quem tem módulo 'atlas' liberado ou admin
CREATE POLICY "atlas_opps_select"
  ON public.atlas_opportunities
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND (p.role = 'admin' OR 'atlas' = ANY(p.extra_sidebar_items))
    )
  );

CREATE POLICY "atlas_opps_insert"
  ON public.atlas_opportunities
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND (p.role = 'admin' OR 'atlas' = ANY(p.extra_sidebar_items))
    )
  );

CREATE POLICY "atlas_opps_update"
  ON public.atlas_opportunities
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND (p.role = 'admin' OR 'atlas' = ANY(p.extra_sidebar_items))
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid()
        AND (p.role = 'admin' OR 'atlas' = ANY(p.extra_sidebar_items))
    )
  );

CREATE POLICY "atlas_opps_delete_admin"
  ON public.atlas_opportunities
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.user_id = auth.uid() AND p.role = 'admin'
    )
  );

-- 5) Indexes
CREATE INDEX idx_atlas_opps_status ON public.atlas_opportunities(status);
CREATE INDEX idx_atlas_opps_campaign ON public.atlas_opportunities(campaign_id);
CREATE INDEX idx_atlas_opps_owner ON public.atlas_opportunities(automation_owner);
CREATE INDEX idx_atlas_opps_created ON public.atlas_opportunities(created_at DESC);
CREATE INDEX idx_atlas_opps_nap ON public.atlas_opportunities(nap_id);

-- 6) Triggers
CREATE TRIGGER trg_atlas_opps_updated_at
  BEFORE UPDATE ON public.atlas_opportunities
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.atlas_opps_status_change()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.last_status_change_at = now();
    IF NEW.status = 'CLIENTE' AND NEW.converted_at IS NULL THEN
      NEW.converted_at = now();
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER trg_atlas_opps_status_change
  BEFORE UPDATE ON public.atlas_opportunities
  FOR EACH ROW EXECUTE FUNCTION public.atlas_opps_status_change();
