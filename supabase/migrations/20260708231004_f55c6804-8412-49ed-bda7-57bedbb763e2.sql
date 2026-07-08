CREATE POLICY "Retencao final queue members read conversations"
  ON public.k2cob_conversations FOR SELECT
  TO authenticated
  USING (
    origem = 'retencao_final'
    AND public.is_k2talks_queue_member('retencao_final', auth.uid())
  );

CREATE POLICY "Retencao final queue members update conversations"
  ON public.k2cob_conversations FOR UPDATE
  TO authenticated
  USING (
    origem = 'retencao_final'
    AND public.is_k2talks_queue_member('retencao_final', auth.uid())
  );