SELECT cron.schedule(
  'k2cob-reply-pending-morning',
  '5 12 * * 1-6',
  $$SELECT net.http_post(
    url:='https://qzzhdsrerqvbgrenptyo.supabase.co/functions/v1/k2cob-ai-reengajar',
    headers:='{"Content-Type":"application/json","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF6emhkc3JlcnF2YmdyZW5wdHlvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU3NDI5OTcsImV4cCI6MjA5MTMxODk5N30.Iy-63RCSEKa1-27ZoPfB7Gg2i_o_Mbyrw57nZlbMHSM"}'::jsonb,
    body:='{"mode":"reply_pending","max_hours":16,"limit":150}'::jsonb
  );$$
);