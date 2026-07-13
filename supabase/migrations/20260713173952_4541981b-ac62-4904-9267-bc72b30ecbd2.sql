DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname='k2cob-lembrete-suave-d2-report-hourly') THEN
    PERFORM cron.unschedule('k2cob-lembrete-suave-d2-report-hourly');
  END IF;
END $$;

SELECT cron.schedule(
  'k2cob-lembrete-suave-d2-report-hourly',
  '0 12-23 * * *',
  $$SELECT net.http_post(
    url:='https://qzzhdsrerqvbgrenptyo.supabase.co/functions/v1/k2cob-lembrete-suave-d2-report',
    headers:='{"Content-Type":"application/json","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF6emhkc3JlcnF2YmdyZW5wdHlvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU3NDI5OTcsImV4cCI6MjA5MTMxODk5N30.Iy-63RCSEKa1-27ZoPfB7Gg2i_o_Mbyrw57nZlbMHSM"}'::jsonb,
    body:='{"source":"cron","job":"k2cob-lembrete-suave-d2-report-hourly"}'::jsonb
  );$$
);