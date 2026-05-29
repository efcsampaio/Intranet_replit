-- ===== Presença dos cobradores na fila =====
CREATE TABLE public.k2cob_agent_presence (
  user_id uuid PRIMARY KEY,
  entered_at timestamptz NOT NULL DEFAULT now(),
  last_heartbeat timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'online' -- online | pausa | offline
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.k2cob_agent_presence TO authenticated;
GRANT ALL ON public.k2cob_agent_presence TO service_role;

ALTER TABLE public.k2cob_agent_presence ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Cobranca/admin read presence"
ON public.k2cob_agent_presence FOR SELECT TO authenticated
USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'cobranca'::app_role));

CREATE POLICY "User manage own presence"
ON public.k2cob_agent_presence FOR ALL TO authenticated
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Admin manage any presence"
ON public.k2cob_agent_presence FOR ALL TO authenticated
USING (has_role(auth.uid(), 'admin'::app_role))
WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

-- ===== Conversas =====
CREATE TABLE public.k2cob_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text NOT NULL,
  ixc_client_id text,
  ixc_contract_id text,
  client_name text,
  assigned_to uuid,
  status text NOT NULL DEFAULT 'aguardando', -- aguardando | em_atendimento | encerrada
  last_message_at timestamptz,
  last_inbound_at timestamptz,
  assigned_at timestamptz,
  closed_at timestamptz,
  closed_by uuid,
  unread_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_k2cob_conv_phone ON public.k2cob_conversations(phone);
CREATE INDEX idx_k2cob_conv_status ON public.k2cob_conversations(status);
CREATE INDEX idx_k2cob_conv_assigned ON public.k2cob_conversations(assigned_to);
CREATE UNIQUE INDEX idx_k2cob_conv_open_phone
  ON public.k2cob_conversations(phone)
  WHERE status <> 'encerrada';

GRANT SELECT, INSERT, UPDATE, DELETE ON public.k2cob_conversations TO authenticated;
GRANT ALL ON public.k2cob_conversations TO service_role;

ALTER TABLE public.k2cob_conversations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Cobranca/admin manage conversations"
ON public.k2cob_conversations FOR ALL TO authenticated
USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'cobranca'::app_role))
WITH CHECK (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'cobranca'::app_role));

CREATE TRIGGER trg_k2cob_conv_updated
BEFORE UPDATE ON public.k2cob_conversations
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== Mensagens =====
CREATE TABLE public.k2cob_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.k2cob_conversations(id) ON DELETE CASCADE,
  direction text NOT NULL, -- in | out
  body text,
  media_url text,
  media_type text,
  sent_by uuid,
  wa_message_id text,
  wa_status text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_k2cob_msg_conv ON public.k2cob_messages(conversation_id, created_at);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.k2cob_messages TO authenticated;
GRANT ALL ON public.k2cob_messages TO service_role;

ALTER TABLE public.k2cob_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Cobranca/admin manage messages"
ON public.k2cob_messages FOR ALL TO authenticated
USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'cobranca'::app_role))
WITH CHECK (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'cobranca'::app_role));

-- ===== Ponteiro round-robin =====
CREATE TABLE public.k2cob_assignment_state (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  last_assigned_user_id uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.k2cob_assignment_state(id) VALUES (true) ON CONFLICT DO NOTHING;

GRANT SELECT, INSERT, UPDATE ON public.k2cob_assignment_state TO authenticated;
GRANT ALL ON public.k2cob_assignment_state TO service_role;

ALTER TABLE public.k2cob_assignment_state ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Cobranca/admin read rr state"
ON public.k2cob_assignment_state FOR SELECT TO authenticated
USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'cobranca'::app_role));

CREATE POLICY "Service role updates rr state"
ON public.k2cob_assignment_state FOR UPDATE TO authenticated
USING (has_role(auth.uid(), 'admin'::app_role))
WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

-- ===== Função round-robin =====
CREATE OR REPLACE FUNCTION public.k2cob_assign_next(_conversation_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _next_user uuid;
  _last uuid;
BEGIN
  -- considera online: heartbeat < 90s e status='online'
  SELECT last_assigned_user_id INTO _last FROM public.k2cob_assignment_state WHERE id = true;

  -- próximo na ordem após o último atribuído
  SELECT user_id INTO _next_user
  FROM public.k2cob_agent_presence
  WHERE status = 'online'
    AND last_heartbeat > now() - interval '90 seconds'
    AND (_last IS NULL OR user_id > _last)
  ORDER BY user_id ASC
  LIMIT 1;

  -- se não achou, dá a volta no anel
  IF _next_user IS NULL THEN
    SELECT user_id INTO _next_user
    FROM public.k2cob_agent_presence
    WHERE status = 'online'
      AND last_heartbeat > now() - interval '90 seconds'
    ORDER BY user_id ASC
    LIMIT 1;
  END IF;

  -- ninguém online: deixa em espera
  IF _next_user IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE public.k2cob_conversations
  SET assigned_to = _next_user,
      assigned_at = now(),
      status = 'em_atendimento'
  WHERE id = _conversation_id;

  UPDATE public.k2cob_assignment_state
  SET last_assigned_user_id = _next_user,
      updated_at = now()
  WHERE id = true;

  RETURN _next_user;
END;
$$;

-- realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.k2cob_conversations;
ALTER PUBLICATION supabase_realtime ADD TABLE public.k2cob_messages;
ALTER PUBLICATION supabase_realtime ADD TABLE public.k2cob_agent_presence;
