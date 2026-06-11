
-- 1) Função auxiliar: supervisor/admin de uma fila específica
CREATE OR REPLACE FUNCTION public.is_k2talks_queue_supervisor(_user_id uuid, _queue_key text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.k2talks_queue_agents
    WHERE user_id = _user_id
      AND queue_key = _queue_key
      AND active = true
      AND role_in_queue IN ('supervisor','admin')
  );
$$;

-- 2) Remover políticas amplas anteriores
DROP POLICY IF EXISTS "K2Talks queue members manage conversations" ON public.k2cob_conversations;
DROP POLICY IF EXISTS "K2Talks queue members manage messages" ON public.k2cob_messages;
DROP POLICY IF EXISTS "K2Talks queue members manage retencao_final_alvo" ON public.retencao_final_alvo;

-- 3) Novas políticas restritas a supervisores da fila
CREATE POLICY "K2Cob queue supervisors manage conversations"
  ON public.k2cob_conversations
  FOR ALL
  TO authenticated
  USING (public.is_k2talks_queue_supervisor(auth.uid(), 'k2cob'))
  WITH CHECK (public.is_k2talks_queue_supervisor(auth.uid(), 'k2cob'));

CREATE POLICY "K2Cob queue supervisors manage messages"
  ON public.k2cob_messages
  FOR ALL
  TO authenticated
  USING (public.is_k2talks_queue_supervisor(auth.uid(), 'k2cob'))
  WITH CHECK (public.is_k2talks_queue_supervisor(auth.uid(), 'k2cob'));

CREATE POLICY "Retencao final queue supervisors manage"
  ON public.retencao_final_alvo
  FOR ALL
  TO authenticated
  USING (public.is_k2talks_queue_supervisor(auth.uid(), 'retencao_final'))
  WITH CHECK (public.is_k2talks_queue_supervisor(auth.uid(), 'retencao_final'));
