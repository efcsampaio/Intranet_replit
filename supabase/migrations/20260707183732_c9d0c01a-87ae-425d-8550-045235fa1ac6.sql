
-- 1) Agenda enriquecimento noturno de telefones (400 MEGAS) — 5,6,7 UTC (2h-4h SP)
SELECT cron.schedule(
  'renovacao-enrich-400megas-nightly',
  '15 5,6,7 * * *',
  $$SELECT net.http_post(
    url := 'https://qzzhdsrerqvbgrenptyo.supabase.co/functions/v1/renovacao-enrich-phone-bulk',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'x-cron-secret',(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='RENOV_CRON_SECRET' LIMIT 1)
    ),
    body := jsonb_build_object('dry_run', false, 'limit', 500, 'throttle_ms', 300, 'plano_nome', '400 MEGAS')
  );$$
);

-- 2) Kick-off imediato: enriquece já 500 registros hoje para começar a popular o mailing
SELECT net.http_post(
  url := 'https://qzzhdsrerqvbgrenptyo.supabase.co/functions/v1/renovacao-enrich-phone-bulk',
  headers := jsonb_build_object(
    'Content-Type','application/json',
    'x-cron-secret',(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='RENOV_CRON_SECRET' LIMIT 1)
  ),
  body := jsonb_build_object('dry_run', false, 'limit', 500, 'throttle_ms', 300, 'plano_nome', '400 MEGAS')
);
