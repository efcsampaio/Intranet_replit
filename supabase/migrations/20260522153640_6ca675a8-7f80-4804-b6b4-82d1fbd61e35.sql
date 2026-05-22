
CREATE TABLE public.nap_monitor_state (
  prefixo_nap text PRIMARY KEY,
  last_ativos integer NOT NULL DEFAULT 0,
  last_online integer NOT NULL DEFAULT 0,
  last_offline integer NOT NULL DEFAULT 0,
  last_check_at timestamptz NOT NULL DEFAULT now(),
  in_alarm boolean NOT NULL DEFAULT false,
  alarm_started_at timestamptz
);

ALTER TABLE public.nap_monitor_state ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated read nap_monitor_state" ON public.nap_monitor_state
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins manage nap_monitor_state" ON public.nap_monitor_state
  FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE TABLE public.nap_monitor_alarms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prefixo_nap text NOT NULL,
  ativos_total integer NOT NULL,
  ocorreu_em timestamptz NOT NULL DEFAULT now(),
  resolvido_em timestamptz,
  whatsapp_enviado boolean NOT NULL DEFAULT false,
  detalhes jsonb
);

CREATE INDEX idx_nap_monitor_alarms_ocorreu ON public.nap_monitor_alarms (ocorreu_em DESC);
CREATE INDEX idx_nap_monitor_alarms_aberto ON public.nap_monitor_alarms (prefixo_nap) WHERE resolvido_em IS NULL;

ALTER TABLE public.nap_monitor_alarms ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated read nap_monitor_alarms" ON public.nap_monitor_alarms
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Admins manage nap_monitor_alarms" ON public.nap_monitor_alarms
  FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

ALTER PUBLICATION supabase_realtime ADD TABLE public.nap_monitor_alarms;
ALTER TABLE public.nap_monitor_alarms REPLICA IDENTITY FULL;
