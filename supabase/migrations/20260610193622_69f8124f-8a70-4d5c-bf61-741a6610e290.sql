CREATE TABLE IF NOT EXISTS public.k2talks_queue_agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_key text NOT NULL REFERENCES public.k2talks_queues(key) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role_in_queue text NOT NULL DEFAULT 'operador',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (queue_key, user_id)
);

GRANT SELECT ON public.k2talks_queue_agents TO authenticated;
GRANT ALL ON public.k2talks_queue_agents TO service_role;

ALTER TABLE public.k2talks_queue_agents ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage queue agents" ON public.k2talks_queue_agents
  FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Authenticated read queue agents" ON public.k2talks_queue_agents
  FOR SELECT TO authenticated
  USING (true);

CREATE INDEX IF NOT EXISTS idx_k2talks_queue_agents_queue ON public.k2talks_queue_agents(queue_key, active);
CREATE INDEX IF NOT EXISTS idx_k2talks_queue_agents_user ON public.k2talks_queue_agents(user_id);

CREATE OR REPLACE FUNCTION public.set_updated_at_k2talks_queue_agents()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;

DROP TRIGGER IF EXISTS trg_k2talks_queue_agents_updated ON public.k2talks_queue_agents;
CREATE TRIGGER trg_k2talks_queue_agents_updated
BEFORE UPDATE ON public.k2talks_queue_agents
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at_k2talks_queue_agents();