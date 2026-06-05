
-- Garante RLS ativa em realtime.messages
ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "retencao_final_alvo realtime read admin/cobranca"
  ON realtime.messages;

CREATE POLICY "retencao_final_alvo realtime read admin/cobranca"
ON realtime.messages
FOR SELECT
TO authenticated
USING (
  realtime.topic() = 'retencao_final_alvo'
  AND (
    public.has_role(auth.uid(), 'admin')
    OR public.has_role(auth.uid(), 'cobranca')
  )
);
