
CREATE TABLE public.k2cob_resend_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid,
  phone text NOT NULL,
  body text NOT NULL,
  original_message_id uuid,
  status text NOT NULL DEFAULT 'pending',
  attempts int NOT NULL DEFAULT 0,
  error text,
  wa_message_id text,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_k2cob_resend_queue_status ON public.k2cob_resend_queue(status, created_at);

GRANT SELECT ON public.k2cob_resend_queue TO authenticated;
GRANT ALL ON public.k2cob_resend_queue TO service_role;

ALTER TABLE public.k2cob_resend_queue ENABLE ROW LEVEL SECURITY;

CREATE POLICY "admins read resend queue"
ON public.k2cob_resend_queue FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'admin'));
