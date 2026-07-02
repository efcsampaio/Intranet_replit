
-- Sweep aguardando_pagamento a cada 5 minutos
SELECT cron.unschedule('k2cob-sweep-aguardando-pagamento') WHERE EXISTS (
  SELECT 1 FROM cron.job WHERE jobname = 'k2cob-sweep-aguardando-pagamento'
);

SELECT cron.schedule(
  'k2cob-sweep-aguardando-pagamento',
  '*/5 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://qzzhdsrerqvbgrenptyo.supabase.co/functions/v1/k2cob-sweep-aguardando-pagamento',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || current_setting('app.settings.service_role_key', true)
    ),
    body := '{}'::jsonb
  );
  $$
);
