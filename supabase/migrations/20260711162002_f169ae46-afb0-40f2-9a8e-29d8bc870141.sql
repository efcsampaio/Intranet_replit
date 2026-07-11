DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'atlas-elis-nudge-tick-5min') THEN
    PERFORM cron.unschedule('atlas-elis-nudge-tick-5min');
  END IF;
END $$;

SELECT cron.schedule(
  'atlas-elis-nudge-tick-5min',
  '*/5 * * * *',
  $$SELECT net.http_post(
    url:='https://qzzhdsrerqvbgrenptyo.supabase.co/functions/v1/atlas-elis-nudge-tick',
    headers:='{"Content-Type":"application/json","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXAiOiJxenpoZHNyZXJxdmJncmVucHR5byIsInJvbGUiOiJhbm9uIiwiaWF0IjoxNzc1NzQyOTk3LCJleHAiOjIwOTEzMTg5OTl9.Iy-63RCSEKa1-27ZoPfB7Gg2i_o_Mbyrw57nZlbMHSM"}'::jsonb,
    body:='{"source":"cron","job":"atlas-elis-nudge-tick-5min"}'::jsonb
  );$$
);