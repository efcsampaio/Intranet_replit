
-- 1) Mapeamento veículo ↔ técnico ↔ usuário
CREATE TABLE public.torre_veiculos_mapeamento (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_id text NOT NULL UNIQUE,
  placa text,
  nome_tecnico text NOT NULL,
  ixc_funcionario_id text,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ativo boolean NOT NULL DEFAULT true,
  observacoes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.torre_veiculos_mapeamento TO authenticated;
GRANT ALL ON public.torre_veiculos_mapeamento TO service_role;
ALTER TABLE public.torre_veiculos_mapeamento ENABLE ROW LEVEL SECURITY;

CREATE POLICY "torre_mapeamento_select_admin_noc"
  ON public.torre_veiculos_mapeamento FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'noc'));
CREATE POLICY "torre_mapeamento_modify_admin_noc"
  ON public.torre_veiculos_mapeamento FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'noc'))
  WITH CHECK (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'noc'));

-- 2) Telemetria bruta (posições/eventos do Mobiltracker)
CREATE TABLE public.torre_telemetria_eventos (
  id bigserial PRIMARY KEY,
  vehicle_id text NOT NULL,
  ts timestamptz NOT NULL,
  lat double precision,
  lng double precision,
  speed_kmh numeric(6,2),
  ignition boolean,
  odometer_km numeric(12,2),
  event_type text,
  endereco text,
  raw jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX torre_telemetria_vehicle_ts_idx
  ON public.torre_telemetria_eventos (vehicle_id, ts DESC);
CREATE INDEX torre_telemetria_ts_idx
  ON public.torre_telemetria_eventos (ts DESC);
CREATE UNIQUE INDEX torre_telemetria_dedup_idx
  ON public.torre_telemetria_eventos (vehicle_id, ts, event_type);

GRANT SELECT ON public.torre_telemetria_eventos TO authenticated;
GRANT ALL ON public.torre_telemetria_eventos TO service_role;
ALTER TABLE public.torre_telemetria_eventos ENABLE ROW LEVEL SECURITY;
CREATE POLICY "torre_telemetria_select_admin_noc"
  ON public.torre_telemetria_eventos FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'noc'));

-- 3) Performance diária agregada
CREATE TABLE public.torre_performance_diaria (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dia date NOT NULL,
  vehicle_id text NOT NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  nome_tecnico text,
  km_rodado numeric(10,2) DEFAULT 0,
  horas_ignicao numeric(6,2) DEFAULT 0,
  paradas_qtd integer DEFAULT 0,
  almoco_minutos integer DEFAULT 0,
  ociosidade_minutos integer DEFAULT 0,
  os_concluidas integer DEFAULT 0,
  tempo_medio_os_min integer DEFAULT 0,
  aderencia_rota_pct numeric(5,2),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (dia, vehicle_id)
);
GRANT SELECT ON public.torre_performance_diaria TO authenticated;
GRANT ALL ON public.torre_performance_diaria TO service_role;
ALTER TABLE public.torre_performance_diaria ENABLE ROW LEVEL SECURITY;
CREATE POLICY "torre_perf_select_admin_noc"
  ON public.torre_performance_diaria FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'noc'));

-- 4) Log de execução do sync (cron Mobiltracker)
CREATE TABLE public.torre_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status text NOT NULL DEFAULT 'running',
  source text NOT NULL DEFAULT 'mobiltracker',
  eventos_lidos integer DEFAULT 0,
  eventos_inseridos integer DEFAULT 0,
  veiculos_atualizados integer DEFAULT 0,
  error text,
  meta jsonb
);
GRANT SELECT ON public.torre_sync_runs TO authenticated;
GRANT ALL ON public.torre_sync_runs TO service_role;
ALTER TABLE public.torre_sync_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "torre_sync_select_admin_noc"
  ON public.torre_sync_runs FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'noc'));

-- updated_at trigger
CREATE TRIGGER torre_mapeamento_updated
  BEFORE UPDATE ON public.torre_veiculos_mapeamento
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER torre_perf_updated
  BEFORE UPDATE ON public.torre_performance_diaria
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
