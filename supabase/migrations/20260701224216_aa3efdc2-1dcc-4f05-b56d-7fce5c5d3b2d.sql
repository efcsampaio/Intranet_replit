
CREATE TABLE public.last_mile_equipamento_modelo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ixc_produto_id text UNIQUE NOT NULL,
  descricao text NOT NULL,
  categoria text,
  fabricante text,
  ativo boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE public.last_mile_equipamento (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ixc_comodato_id text UNIQUE NOT NULL,
  ixc_cliente_id text,
  ixc_contrato_id text,
  ixc_produto_id text,
  modelo_id uuid REFERENCES public.last_mile_equipamento_modelo(id) ON DELETE SET NULL,
  descricao text,
  mac text,
  serial text,
  patrimonio text,
  status_comodato text,
  filial_id text,
  data_comodato date,
  contrato_status text,
  contrato_status_internet text,
  cliente_nome text,
  cliente_telefone text,
  os_abertas_30d int DEFAULT 0,
  os_totais_90d int DEFAULT 0,
  atendimentos_90d int DEFAULT 0,
  cancelamento_flag boolean DEFAULT false,
  ultima_os_at timestamptz,
  metricas_synced_at timestamptz,
  synced_at timestamptz DEFAULT now()
);
CREATE INDEX idx_last_mile_equip_modelo ON public.last_mile_equipamento (modelo_id);
CREATE INDEX idx_last_mile_equip_cliente ON public.last_mile_equipamento (ixc_cliente_id);
CREATE INDEX idx_last_mile_equip_contrato ON public.last_mile_equipamento (ixc_contrato_id);
CREATE INDEX idx_last_mile_equip_status ON public.last_mile_equipamento (status_comodato);

CREATE TABLE public.last_mile_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo text NOT NULL,
  started_at timestamptz DEFAULT now(),
  finished_at timestamptz,
  status text DEFAULT 'running',
  processados int DEFAULT 0,
  novos int DEFAULT 0,
  atualizados int DEFAULT 0,
  erros int DEFAULT 0,
  mensagem text
);

GRANT SELECT ON public.last_mile_equipamento_modelo TO authenticated;
GRANT SELECT ON public.last_mile_equipamento TO authenticated;
GRANT SELECT ON public.last_mile_sync_runs TO authenticated;
GRANT ALL ON public.last_mile_equipamento_modelo TO service_role;
GRANT ALL ON public.last_mile_equipamento TO service_role;
GRANT ALL ON public.last_mile_sync_runs TO service_role;

ALTER TABLE public.last_mile_equipamento_modelo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.last_mile_equipamento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.last_mile_sync_runs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "TI le modelos" ON public.last_mile_equipamento_modelo
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(),'admin'::app_role)
    OR public.has_role(auth.uid(),'noc'::app_role)
    OR public.has_role(auth.uid(),'suporte'::app_role)
    OR public.has_role(auth.uid(),'supervisor'::app_role)
  );

CREATE POLICY "TI le parque" ON public.last_mile_equipamento
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(),'admin'::app_role)
    OR public.has_role(auth.uid(),'noc'::app_role)
    OR public.has_role(auth.uid(),'suporte'::app_role)
    OR public.has_role(auth.uid(),'supervisor'::app_role)
  );

CREATE POLICY "TI le runs" ON public.last_mile_sync_runs
  FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(),'admin'::app_role)
    OR public.has_role(auth.uid(),'noc'::app_role)
    OR public.has_role(auth.uid(),'suporte'::app_role)
    OR public.has_role(auth.uid(),'supervisor'::app_role)
  );

CREATE TRIGGER trg_last_mile_modelo_touch
  BEFORE UPDATE ON public.last_mile_equipamento_modelo
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
