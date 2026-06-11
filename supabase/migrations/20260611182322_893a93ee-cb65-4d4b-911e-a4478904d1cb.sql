-- Aumenta a frequência da sync de contratos alvo do K2Cob.
-- Antes: 1x/dia às 06h BRT (09:00 UTC) — perdia clientes que entravam em
-- atraso ao longo do dia (vencimentos 5, 10, 23, 30 + 7 dias de bloqueio).
-- Agora: a cada 2h, das 07h às 23h BRT (10-02 UTC).

SELECT cron.unschedule('k2cob-sync-contratos-alvo-diario');

SELECT cron.schedule(
  'k2cob-sync-contratos-alvo-2h',
  '0 10,12,14,16,18,20,22,0,2 * * *',
  $$
  SELECT net.http_post(
    url := 'https://qzzhdsrerqvbgrenptyo.supabase.co/functions/v1/k2cob-sync-contratos-alvo',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key', true)
    ),
    body := '{}'::jsonb
  );
  $$
);