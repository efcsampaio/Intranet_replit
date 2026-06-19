CREATE TABLE IF NOT EXISTS public.bot_support_redirect_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  conversation_id uuid,
  phone text,
  client_name text,
  persona text,
  user_message text NOT NULL,
  bot_reply text NOT NULL,
  context jsonb NOT NULL DEFAULT '{}'::jsonb
);

GRANT SELECT, INSERT ON public.bot_support_redirect_log TO authenticated;
GRANT ALL ON public.bot_support_redirect_log TO service_role;

ALTER TABLE public.bot_support_redirect_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read redirect log"
  ON public.bot_support_redirect_log
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins insert redirect log"
  ON public.bot_support_redirect_log
  FOR INSERT
  TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));

CREATE INDEX IF NOT EXISTS idx_bot_support_redirect_log_created
  ON public.bot_support_redirect_log (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_bot_support_redirect_log_persona
  ON public.bot_support_redirect_log (persona, created_at DESC);