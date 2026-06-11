
-- 1) Helper SECURITY DEFINER: usuário é agente ativo em alguma fila do K2Talks?
CREATE OR REPLACE FUNCTION public.is_k2talks_queue_member(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.k2talks_queue_agents
    WHERE user_id = _user_id AND active = true
  );
$$;

REVOKE ALL ON FUNCTION public.is_k2talks_queue_member(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_k2talks_queue_member(uuid) TO authenticated;

-- 2) k2cob_conversations: membro de fila gerencia tudo
DROP POLICY IF EXISTS "K2Talks queue members manage conversations" ON public.k2cob_conversations;
CREATE POLICY "K2Talks queue members manage conversations"
  ON public.k2cob_conversations FOR ALL
  TO authenticated
  USING (public.is_k2talks_queue_member(auth.uid()))
  WITH CHECK (public.is_k2talks_queue_member(auth.uid()));

-- 3) k2cob_messages: idem
DROP POLICY IF EXISTS "K2Talks queue members manage messages" ON public.k2cob_messages;
CREATE POLICY "K2Talks queue members manage messages"
  ON public.k2cob_messages FOR ALL
  TO authenticated
  USING (public.is_k2talks_queue_member(auth.uid()))
  WITH CHECK (public.is_k2talks_queue_member(auth.uid()));

-- 4) retencao_final_alvo: membro de fila pode ver e gerenciar
DROP POLICY IF EXISTS "K2Talks queue members manage retencao_final_alvo" ON public.retencao_final_alvo;
CREATE POLICY "K2Talks queue members manage retencao_final_alvo"
  ON public.retencao_final_alvo FOR ALL
  TO authenticated
  USING (public.is_k2talks_queue_member(auth.uid()))
  WITH CHECK (public.is_k2talks_queue_member(auth.uid()));
