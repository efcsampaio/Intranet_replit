
CREATE TABLE public.k2cob_unlock_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid REFERENCES public.k2cob_conversations(id) ON DELETE SET NULL,
  ixc_contrato_id text NOT NULL,
  client_name text,
  phone text,
  unlock_kind text NOT NULL CHECK (unlock_kind IN ('confianca', 'especial')),
  success boolean NOT NULL DEFAULT false,
  already_used_in_cycle boolean DEFAULT false,
  motivo text,
  comprovante_resumo text,
  ixc_response jsonb DEFAULT '{}'::jsonb,
  navigation_confirmed boolean,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_k2cob_unlock_events_created ON public.k2cob_unlock_events(created_at DESC);
CREATE INDEX idx_k2cob_unlock_events_contrato ON public.k2cob_unlock_events(ixc_contrato_id);

GRANT SELECT ON public.k2cob_unlock_events TO authenticated;
GRANT ALL ON public.k2cob_unlock_events TO service_role;

ALTER TABLE public.k2cob_unlock_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "unlock_events_read_authenticated"
  ON public.k2cob_unlock_events FOR SELECT TO authenticated USING (true);

CREATE POLICY "unlock_events_service_all"
  ON public.k2cob_unlock_events FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.crm_master_contact
  ADD COLUMN IF NOT EXISTS notify_k2cob_unlock_report boolean NOT NULL DEFAULT false;

-- Cron 30 em 30 min
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'k2cob-unlock-report-30min') THEN
    PERFORM cron.unschedule('k2cob-unlock-report-30min');
  END IF;
END $$;

SELECT cron.schedule(
  'k2cob-unlock-report-30min',
  '*/30 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://qzzhdsrerqvbgrenptyo.supabase.co/functions/v1/k2cob-unlock-report',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key', true)
    ),
    body := '{}'::jsonb
  );
  $$
);
