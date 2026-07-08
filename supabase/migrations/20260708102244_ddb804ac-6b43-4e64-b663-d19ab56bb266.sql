
-- =========================================================
-- Dispatch Ops MVP: catálogo, run log, RPCs de acesso a cron
-- =========================================================

-- 1. campaign_registry: catálogo declarativo das campanhas
CREATE TABLE public.campaign_registry (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  grupo TEXT NOT NULL CHECK (grupo IN ('renovacao','lembrete','k2cob','winback','agenda','atlas','outros')),
  persona TEXT,
  edge_function TEXT NOT NULL,
  outreach_table TEXT,
  outreach_time_column TEXT DEFAULT 'sent_at',
  outreach_status_filter TEXT,
  cron_job_name TEXT,
  descricao TEXT,
  cadencia_humana TEXT,
  teto_teorico_dia INT,
  ativo BOOLEAN NOT NULL DEFAULT true,
  criado_em TIMESTAMPTZ NOT NULL DEFAULT now()
);

GRANT SELECT ON public.campaign_registry TO authenticated;
GRANT ALL ON public.campaign_registry TO service_role;
ALTER TABLE public.campaign_registry ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admin/supervisor podem ler campaign_registry"
ON public.campaign_registry FOR SELECT TO authenticated
USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'supervisor'));

-- 2. campaign_run_log: 1 linha por execução de campanha
CREATE TABLE public.campaign_run_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_key TEXT NOT NULL REFERENCES public.campaign_registry(key) ON DELETE CASCADE,
  run_id TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  sent INT DEFAULT 0,
  failed INT DEFAULT 0,
  blocked INT DEFAULT 0,
  no_phone INT DEFAULT 0,
  pool_size INT,
  limit_configurado INT,
  payload_used JSONB,
  status TEXT CHECK (status IN ('running','ok','partial','failed','empty')),
  error_message TEXT
);
CREATE INDEX idx_campaign_run_log_key_started ON public.campaign_run_log(campaign_key, started_at DESC);
CREATE INDEX idx_campaign_run_log_started ON public.campaign_run_log(started_at DESC);

GRANT SELECT ON public.campaign_run_log TO authenticated;
GRANT ALL ON public.campaign_run_log TO service_role;
ALTER TABLE public.campaign_run_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admin/supervisor podem ler campaign_run_log"
ON public.campaign_run_log FOR SELECT TO authenticated
USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'supervisor'));

-- 3. campaign_dispatch_config (Fase 2, criada vazia)
CREATE TABLE public.campaign_dispatch_config (
  campaign_key TEXT PRIMARY KEY REFERENCES public.campaign_registry(key) ON DELETE CASCADE,
  payload_override JSONB,
  pausado BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by UUID REFERENCES auth.users(id)
);
GRANT SELECT ON public.campaign_dispatch_config TO authenticated;
GRANT ALL ON public.campaign_dispatch_config TO service_role;
ALTER TABLE public.campaign_dispatch_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admin lê config" ON public.campaign_dispatch_config
FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin'));

-- 4. campaign_config_audit (Fase 2)
CREATE TABLE public.campaign_config_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_key TEXT NOT NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  changed_by UUID REFERENCES auth.users(id),
  field TEXT NOT NULL,
  old_value JSONB,
  new_value JSONB
);
GRANT SELECT ON public.campaign_config_audit TO authenticated;
GRANT ALL ON public.campaign_config_audit TO service_role;
ALTER TABLE public.campaign_config_audit ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admin lê audit" ON public.campaign_config_audit
FOR SELECT TO authenticated USING (public.has_role(auth.uid(),'admin'));

-- =========================================================
-- 5. RPCs security-definer
-- =========================================================

CREATE OR REPLACE FUNCTION public.admin_list_cron_jobs()
RETURNS TABLE(jobname TEXT, schedule TEXT, active BOOLEAN, command TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'supervisor')) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  RETURN QUERY
    SELECT j.jobname::text, j.schedule::text, j.active, j.command::text
    FROM cron.job j
    WHERE j.active = true
    ORDER BY j.jobname;
END $$;

CREATE OR REPLACE FUNCTION public.admin_list_cron_runs(_jobname TEXT, _limit INT DEFAULT 20)
RETURNS TABLE(runid BIGINT, start_time TIMESTAMPTZ, end_time TIMESTAMPTZ, status TEXT, return_message TEXT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'supervisor')) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  RETURN QUERY
    SELECT r.runid, r.start_time, r.end_time, r.status::text, r.return_message::text
    FROM cron.job_run_details r
    JOIN cron.job j ON j.jobid = r.jobid
    WHERE j.jobname = _jobname
    ORDER BY r.start_time DESC
    LIMIT COALESCE(_limit, 20);
END $$;

-- Count "sent hoje" por campanha — roteia por outreach_table
CREATE OR REPLACE FUNCTION public.campaign_sent_today(_key TEXT)
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  reg RECORD;
  cnt INT := 0;
  sql TEXT;
  since TIMESTAMPTZ;
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'supervisor')) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  SELECT * INTO reg FROM public.campaign_registry WHERE key = _key;
  IF NOT FOUND OR reg.outreach_table IS NULL THEN RETURN 0; END IF;

  -- 00h de hoje em SP
  since := date_trunc('day', (now() AT TIME ZONE 'America/Sao_Paulo')) AT TIME ZONE 'America/Sao_Paulo';

  sql := format(
    'SELECT count(*)::int FROM public.%I WHERE %I >= $1',
    reg.outreach_table, reg.outreach_time_column
  );
  IF reg.outreach_status_filter IS NOT NULL THEN
    sql := sql || format(' AND %s', reg.outreach_status_filter);
  END IF;

  EXECUTE sql INTO cnt USING since;
  RETURN COALESCE(cnt, 0);
EXCEPTION WHEN OTHERS THEN
  RETURN 0;
END $$;

-- Overview agregado — 1 chamada devolve tudo que o painel precisa
CREATE OR REPLACE FUNCTION public.admin_dispatch_ops_overview()
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  result JSONB;
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'supervisor')) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  SELECT jsonb_build_object(
    'generated_at', now(),
    'campaigns', COALESCE(jsonb_agg(row_to_json(c) ORDER BY c.grupo, c.label), '[]'::jsonb)
  )
  INTO result
  FROM (
    SELECT
      r.key, r.label, r.grupo, r.persona, r.edge_function,
      r.cron_job_name, r.cadencia_humana, r.teto_teorico_dia,
      r.outreach_table, r.ativo,
      (SELECT j.schedule FROM cron.job j WHERE j.jobname = r.cron_job_name LIMIT 1) AS cron_schedule,
      (SELECT j.active FROM cron.job j WHERE j.jobname = r.cron_job_name LIMIT 1) AS cron_active,
      public.campaign_sent_today(r.key) AS sent_today,
      COALESCE((
        SELECT jsonb_agg(row_to_json(l) ORDER BY l.started_at DESC)
        FROM (
          SELECT started_at, finished_at, sent, failed, blocked, no_phone,
                 pool_size, limit_configurado, status, error_message
          FROM public.campaign_run_log
          WHERE campaign_key = r.key
          ORDER BY started_at DESC
          LIMIT 5
        ) l
      ), '[]'::jsonb) AS last_runs
    FROM public.campaign_registry r
    WHERE r.ativo = true
  ) c;

  RETURN result;
END $$;

-- Sobreposição: telefones com >=2 campanhas em 24h
CREATE OR REPLACE FUNCTION public.admin_spam_overlap_today()
RETURNS TABLE(phone TEXT, campanhas TEXT[], total INT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  since TIMESTAMPTZ := now() - INTERVAL '24 hours';
BEGIN
  IF NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'supervisor')) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;
  RETURN QUERY
  WITH env AS (
    SELECT phone, 'renovacao'::text AS camp FROM public.renovacao_outreach WHERE sent_at >= since AND status='sent'
    UNION ALL
    SELECT phone, 'lembrete-d1' FROM public.lembrete_vencimento_outreach WHERE sent_at >= since
    UNION ALL
    SELECT phone, 'sorte-ultima-chamada' FROM public.lembrete_sorte_ultima_chamada_outreach WHERE sent_at >= since
    UNION ALL
    SELECT phone, 'k2cob' FROM public.k2cob_outreach WHERE sent_at >= since
    UNION ALL
    SELECT phone, 'crm-outbound' FROM public.crm_outbound_log WHERE sent_at >= since
    UNION ALL
    SELECT phone, 'whatsapp-outreach' FROM public.whatsapp_outreach WHERE created_at >= since
  )
  SELECT env.phone, array_agg(DISTINCT env.camp)::text[], count(*)::int
  FROM env
  WHERE env.phone IS NOT NULL AND env.phone <> ''
  GROUP BY env.phone
  HAVING count(DISTINCT env.camp) >= 2
  ORDER BY count(*) DESC
  LIMIT 50;
EXCEPTION WHEN OTHERS THEN
  RETURN;
END $$;

-- Retenção 30d (chamada por cron dedicado depois)
CREATE OR REPLACE FUNCTION public.campaign_run_log_prune()
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE deleted INT;
BEGIN
  DELETE FROM public.campaign_run_log WHERE started_at < now() - INTERVAL '30 days';
  GET DIAGNOSTICS deleted = ROW_COUNT;
  RETURN deleted;
END $$;

-- =========================================================
-- 6. Seed campaign_registry
-- =========================================================
INSERT INTO public.campaign_registry
  (key, label, grupo, persona, edge_function, outreach_table, outreach_time_column, outreach_status_filter, cron_job_name, cadencia_humana, teto_teorico_dia, descricao) VALUES
-- Renovação
('renovacao-bulk-pilot','Renovação — Bulk Piloto','renovacao','Cecilia','renovacao-bulk-pilot','renovacao_outreach','sent_at','status=''sent''','renovacao-bulk-pilot-auto-hourly','A cada hora, seg–sáb, 09h–20h SP',600,'1ª abordagem virgem por plano. ⚠️ Default aponta 200 MEGAS (base zerada); mailing virgem hoje é 200 MEGAS PLUS.'),
('renovacao-ai-segunda-chamada','Renovação — 2ª Chamada','renovacao','Cecilia','renovacao-ai-segunda-chamada','renovacao_outreach','sent_at','status=''sent''','renovacao-ai-segunda-chamada-hourly','A cada hora, seg–sex, 09h–17h SP',1350,'Reengaja quem recebeu 1ª e não respondeu (24h–7d). Limit 150/execução.'),
('renovacao-ai-reengajar','Renovação — Reengajar 23h','renovacao','Cecilia','renovacao-ai-reengajar','renovacao_outreach','sent_at','status=''sent''','renovacao-ai-reengajar-2h','2 em 2h (07,09,11,13,15,17 SP)',120,'Reengajar dentro de 23h.'),
('renovacao-nudge-assinatura','Renovação — Nudge Assinatura','renovacao','Cecilia','renovacao-ai-aguardando-assinatura-nudge','renovacao_outreach','sent_at',NULL,'renovacao-nudge-aguardando-assinatura','A cada 2h, 24×7',1440,'Nudge pra quem pediu contrato e não assinou.'),
('renovacao-encerrar','Renovação — Encerrar Ociosas','renovacao','Cecilia','renovacao-ai-encerrar-sem-interacao',NULL,NULL,NULL,'renovacao-ai-encerrar-sem-interacao-1h','A cada hora',NULL,'Encerra conversas sem interação.'),
('renovacao-check','Renovação — Check IXC','renovacao',NULL,'renovacao-check-renewals',NULL,NULL,NULL,'renovacao-check-renewals-5min','A cada 5min, 24×7',NULL,'Detecta renovação concluída no IXC.'),
('renovacao-report','Renovação — Reporte','renovacao',NULL,'renovacao-report-hourly',NULL,NULL,NULL,'renovacao-report-hourly','A cada 30min, 09h–20h SP',NULL,'Reporte interno (grupo).'),
('renovacao-enrich','Renovação — Enrich Telefone','renovacao',NULL,'renovacao-enrich-phone-bulk',NULL,NULL,NULL,'renovacao-enrich-phone-nightly','03h SP (madrugada)',NULL,'Enriquece telefone via IXC.'),

-- Lembrete D-1
('lembrete-d1-dispatch','Lembrete D-1 — Dispatch','lembrete','Bot','lembrete-vencimento-dispatch','lembrete_vencimento_outreach','sent_at',NULL,'lembrete-d1-dispatch','Hora cheia, seg–sáb, 10h–19h SP (limit 500)',5000,'Lembrete de vencimento D-1.'),
('lembrete-d1-loop','Lembrete D-1 — Loop','lembrete','Bot','lembrete-vencimento-dispatch','lembrete_vencimento_outreach','sent_at',NULL,'lembrete-d1-dispatch-loop','A cada 5min, 08h–18h SP (limit 40)',5000,'Loop rápido complementar.'),
('lembrete-d1-sync','Lembrete D-1 — Sync','lembrete',NULL,'lembrete-vencimento-sync',NULL,NULL,NULL,'lembrete-d1-sync','09h30 SP, seg–sáb',NULL,'Monta alvo do dia.'),

-- Sorte em Dia
('sorte-ultima-chamada','Sorte em Dia — Última Chamada','lembrete','Bot','lembrete-sorte-em-dia-ultima-chamada','lembrete_sorte_ultima_chamada_outreach','sent_at',NULL,'lembrete-sorte-em-dia-ultima-chamada-15min','A cada 15min, seg–sáb, 09h–16h SP',1920,'Última chamada Sorte em Dia.'),

-- K2Cob
('k2cob-auto-dispatch','K2Cob — Auto Dispatch','k2cob','Isabela','k2cob-auto-dispatch-all','k2cob_outreach','sent_at',NULL,'k2cob-auto-dispatch-15min','A cada 15min, 24×7',NULL,'Dispara alvo do dia (cota + business hours).'),
('k2cob-resend','K2Cob — Resend Queue','k2cob','Isabela','k2cob-resend-queue','k2cob_outreach','sent_at',NULL,'k2cob-resend-queue-every-5min','A cada 5min, 24×7',NULL,'Reprocessa falhas.'),
('k2cob-sweep-pagamento','K2Cob — Sweep Pagamento','k2cob',NULL,'k2cob-sweep-aguardando-pagamento',NULL,NULL,NULL,'k2cob-sweep-aguardando-pagamento','A cada 5min, 24×7',NULL,'Detecta pagamento e desbloqueia.'),
('k2cob-escalate','K2Cob — Escalate Silêncio','k2cob',NULL,'k2cob-escalate-silencio',NULL,NULL,NULL,'k2cob-escalate-silencio-5m','A cada 5min, 24×7',NULL,'Escalona silêncio.'),
('k2cob-sync-alvo','K2Cob — Sync Alvo','k2cob',NULL,'k2cob-sync-contratos-alvo',NULL,NULL,NULL,'k2cob-sync-contratos-alvo-2h','A cada 2h',NULL,'Sync IXC alvo do dia.'),
('k2cob-atraso-report','K2Cob — Atraso Report','k2cob',NULL,'k2cob-atraso-report',NULL,NULL,NULL,'k2cob-atraso-report-30min','A cada 30min, 09h–18h seg–sáb',NULL,'Reporte grupo interno.'),
('k2cob-hourly-summary','K2Cob — Hourly Summary','k2cob',NULL,'k2cob-hourly-summary',NULL,NULL,NULL,'k2cob-hourly-summary','Hora cheia, 09h–20h seg–sáb',NULL,'Reporte.'),
('k2cob-daily-summary','K2Cob — Daily Summary','k2cob',NULL,'k2cob-daily-summary',NULL,NULL,NULL,'k2cob-daily-summary-19h-brt','19h SP',NULL,'Fechamento diário.'),
('k2cob-unlock-report','K2Cob — Unlock Report','k2cob',NULL,'k2cob-unlock-report',NULL,NULL,NULL,'k2cob-unlock-report-30min','A cada 30min, 24×7',NULL,'Reporte de desbloqueios.'),

-- Winback / Churn
('winback-second-engagement','Winback — 2º Engajamento','winback','Bot','winback-second-engagement','client_outreach_log','sent_at',NULL,'winback-second-engagement-15min','A cada 15min',NULL,'2º engajamento winback.'),
('winback-auto-second-shot','Winback — 2º Shot Copa','winback','Bot','winback-auto-second-shot','client_outreach_log','sent_at',NULL,'winback-auto-second-shot-30min','A cada 30min',NULL,'2º shot Copa (business hours).'),
('churn-campaign-drain','Churn — Campaign Drain','winback','Bot','churn-campaign-drain','client_outreach_log','sent_at',NULL,'churn-campaign-drain-every-minute','A cada 1min (limit 1)',1440,'Drena campanha de churn 1x/min.'),

-- Agenda instalação
('agenda-hoje-poll','Agenda — Poll Hoje','agenda','Bot','agenda-instalacoes-auto-dispatch','installation_contacts','created_at',NULL,'agenda-instalacoes-dispatch-today-poll-10min','A cada 10min, 07h–18h SP',NULL,'Confirmações do dia.'),
('agenda-reforco-08h','Agenda — Reforço 08h','agenda','Bot','agenda-instalacoes-auto-dispatch','installation_contacts','created_at',NULL,'agenda-instalacoes-dispatch-reforco-08h','08h SP',NULL,'Reforço manhã.'),
('agenda-18h','Agenda — Envio 18h','agenda','Bot','agenda-instalacoes-auto-dispatch','installation_contacts','created_at',NULL,'agenda-instalacoes-dispatch-18h','18h SP',NULL,'Confirmação D+1.'),
('agenda-antecipacao','Agenda — Antecipação','agenda','Bot','agenda-antecipacao-run',NULL,NULL,NULL,'agenda-antecipacao-19h','19h SP, seg–sáb',NULL,'Antecipação D+1.'),

-- Atlas
('atlas-maestro-pilot','Atlas — Maestro Pilot','atlas',NULL,'atlas-maestro-pilot-tick','atlas_campaign_events','created_at',NULL,'atlas-maestro-pilot-tick-every-2min','A cada 2min',NULL,'Piloto Atlas Maestro.'),
('atlas-maestro-tick','Atlas — Maestro Tick','atlas',NULL,'atlas-maestro-tick',NULL,NULL,NULL,'atlas-maestro-tick-15min','A cada 15min',NULL,'Drenagem geral.'),
('atlas-copilot-insights','Atlas — Copilot Insights','atlas',NULL,'atlas-copilot-generate-insights',NULL,NULL,NULL,'atlas-copilot-generate-insights-every-15min','A cada 15min',NULL,'Gera insights.'),
('atlas-intelligence','Atlas — Intelligence Compute','atlas',NULL,'atlas-intelligence-compute',NULL,NULL,NULL,'atlas-intelligence-compute-6h','A cada 6h',NULL,'Aprendizado L1/L2.');
