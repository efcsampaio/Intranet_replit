
CREATE TABLE public.elis_evaluations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL UNIQUE REFERENCES public.whatsapp_conversations(id) ON DELETE CASCADE,
  campaign_id UUID REFERENCES public.atlas_campaigns(id) ON DELETE SET NULL,
  template_name TEXT,
  duration_seconds INTEGER,
  message_count INTEGER,
  plano_recomendado TEXT,
  plano_contratado TEXT,
  loss_reason TEXT CHECK (loss_reason IN ('preco','fidelidade','cobertura','concorrencia','cliente_desistiu','sem_resposta','atendimento_humano','plano_inadequado','outro')),
  handoff_realizado BOOLEAN NOT NULL DEFAULT FALSE,
  resultado_final TEXT CHECK (resultado_final IN ('venda','perda','em_aberto','transferido')),
  classificacao TEXT CHECK (classificacao IN ('verde','amarelo','vermelho')),
  supervisor_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  supervisor_note TEXT,
  reviewed_at TIMESTAMPTZ,
  auto_generated BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_elis_eval_created ON public.elis_evaluations(created_at DESC);
CREATE INDEX idx_elis_eval_campaign ON public.elis_evaluations(campaign_id);
CREATE INDEX idx_elis_eval_resultado ON public.elis_evaluations(resultado_final);

GRANT SELECT, INSERT, UPDATE ON public.elis_evaluations TO authenticated;
GRANT ALL ON public.elis_evaluations TO service_role;

ALTER TABLE public.elis_evaluations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins/supervisores leem avaliações"
ON public.elis_evaluations FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'supervisor'));

CREATE POLICY "Admins/supervisores atualizam avaliações"
ON public.elis_evaluations FOR UPDATE TO authenticated
USING (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'supervisor'))
WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'supervisor'));

CREATE POLICY "Admins/supervisores inserem avaliações"
ON public.elis_evaluations FOR INSERT TO authenticated
WITH CHECK (public.has_role(auth.uid(), 'admin') OR public.has_role(auth.uid(), 'supervisor'));

CREATE TRIGGER update_elis_evaluations_updated_at
BEFORE UPDATE ON public.elis_evaluations
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.elis_build_evaluation(_conversation_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_conv RECORD;
  v_first_msg TIMESTAMPTZ;
  v_last_msg TIMESTAMPTZ;
  v_count INT;
  v_template TEXT;
  v_campaign UUID;
  v_plano_rec TEXT;
  v_plano_ctr TEXT;
  v_handoff BOOL;
  v_resultado TEXT;
BEGIN
  SELECT * INTO v_conv FROM public.whatsapp_conversations WHERE id = _conversation_id;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT MIN(created_at), MAX(created_at), COUNT(*)
    INTO v_first_msg, v_last_msg, v_count
  FROM public.whatsapp_messages
  WHERE conversation_id = _conversation_id;

  SELECT metadata->>'template_name', NULLIF(metadata->>'campaign_id','')::uuid
    INTO v_template, v_campaign
  FROM public.whatsapp_messages
  WHERE conversation_id = _conversation_id
    AND role = 'assistant'
    AND (metadata ? 'template_name' OR metadata ? 'campaign_id')
  ORDER BY created_at ASC
  LIMIT 1;

  SELECT COALESCE(metadata->>'plan_recommended', metadata->>'plano')
    INTO v_plano_rec
  FROM public.whatsapp_messages
  WHERE conversation_id = _conversation_id
    AND role = 'assistant'
    AND (metadata ? 'plan_recommended' OR metadata ? 'plano')
  ORDER BY created_at DESC LIMIT 1;

  SELECT metadata->>'plan_contracted'
    INTO v_plano_ctr
  FROM public.whatsapp_messages
  WHERE conversation_id = _conversation_id
    AND metadata ? 'plan_contracted'
  ORDER BY created_at DESC LIMIT 1;

  v_handoff := v_conv.human_handoff OR v_conv.assigned_to IS NOT NULL OR EXISTS (
    SELECT 1 FROM public.whatsapp_messages
    WHERE conversation_id = _conversation_id AND metadata->>'handoff' = 'commercial'
  );

  v_resultado := CASE
    WHEN v_conv.outcome IN ('vencemos','venda') THEN 'venda'
    WHEN v_conv.outcome IN ('perdemos','perda','sem_interesse') THEN 'perda'
    WHEN v_conv.outcome IN ('transferido_k2talks','transferido') THEN 'transferido'
    WHEN v_conv.status = 'encerrada' THEN 'perda'
    ELSE 'em_aberto'
  END;

  INSERT INTO public.elis_evaluations (
    conversation_id, campaign_id, template_name, duration_seconds, message_count,
    plano_recomendado, plano_contratado, handoff_realizado, resultado_final, auto_generated
  ) VALUES (
    _conversation_id, v_campaign, v_template,
    GREATEST(0, EXTRACT(EPOCH FROM (v_last_msg - v_first_msg))::INT),
    COALESCE(v_count, 0),
    v_plano_rec, v_plano_ctr, v_handoff, v_resultado, TRUE
  )
  ON CONFLICT (conversation_id) DO UPDATE SET
    campaign_id = COALESCE(public.elis_evaluations.campaign_id, EXCLUDED.campaign_id),
    template_name = COALESCE(public.elis_evaluations.template_name, EXCLUDED.template_name),
    duration_seconds = EXCLUDED.duration_seconds,
    message_count = EXCLUDED.message_count,
    plano_recomendado = COALESCE(public.elis_evaluations.plano_recomendado, EXCLUDED.plano_recomendado),
    plano_contratado = COALESCE(public.elis_evaluations.plano_contratado, EXCLUDED.plano_contratado),
    handoff_realizado = EXCLUDED.handoff_realizado,
    resultado_final = EXCLUDED.resultado_final,
    updated_at = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_elis_eval_on_close_fn()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (NEW.status = 'encerrada' AND (OLD.status IS DISTINCT FROM 'encerrada'))
     OR (NEW.closed_at IS NOT NULL AND OLD.closed_at IS NULL) THEN
    PERFORM public.elis_build_evaluation(NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_elis_eval_on_close
AFTER UPDATE ON public.whatsapp_conversations
FOR EACH ROW EXECUTE FUNCTION public.trg_elis_eval_on_close_fn();

CREATE OR REPLACE VIEW public.elis_learnings_v
WITH (security_invoker = true) AS
WITH base AS (
  SELECT * FROM public.elis_evaluations
  WHERE created_at >= now() - INTERVAL '30 days'
),
totais AS (
  SELECT
    COUNT(*)::INT AS total_avaliadas,
    COUNT(*) FILTER (WHERE resultado_final = 'venda')::INT AS total_vendas,
    COUNT(*) FILTER (WHERE resultado_final = 'perda')::INT AS total_perdas,
    COUNT(*) FILTER (WHERE resultado_final = 'em_aberto')::INT AS total_em_aberto,
    COUNT(*) FILTER (WHERE classificacao = 'verde')::INT AS total_verde,
    COUNT(*) FILTER (WHERE classificacao = 'amarelo')::INT AS total_amarelo,
    COUNT(*) FILTER (WHERE classificacao = 'vermelho')::INT AS total_vermelho,
    COUNT(*) FILTER (WHERE handoff_realizado)::INT AS total_handoff,
    COUNT(*) FILTER (WHERE handoff_realizado AND resultado_final = 'venda')::INT AS vendas_pos_handoff,
    AVG(duration_seconds) FILTER (WHERE handoff_realizado)::INT AS tempo_medio_handoff_s
  FROM base
),
motivo_top AS (
  SELECT loss_reason, COUNT(*)::INT AS qt
  FROM base
  WHERE loss_reason IS NOT NULL
  GROUP BY loss_reason
  ORDER BY qt DESC
  LIMIT 3
),
motivos_agg AS (
  SELECT COALESCE(jsonb_agg(jsonb_build_object('motivo', loss_reason, 'qt', qt)), '[]'::jsonb) AS motivos
  FROM motivo_top
),
principal AS (
  SELECT loss_reason AS motivo_principal FROM motivo_top LIMIT 1
),
tpl_top AS (
  SELECT template_name,
         COUNT(*)::INT AS envios,
         COUNT(*) FILTER (WHERE resultado_final = 'venda')::INT AS vendas
  FROM base
  WHERE template_name IS NOT NULL
  GROUP BY template_name
  HAVING COUNT(*) >= 3
  ORDER BY (COUNT(*) FILTER (WHERE resultado_final = 'venda'))::NUMERIC / GREATEST(COUNT(*),1) DESC
  LIMIT 1
)
SELECT
  t.*,
  (SELECT motivo_principal FROM principal) AS motivo_principal_perda,
  (SELECT motivos FROM motivos_agg) AS motivos_top,
  (SELECT template_name FROM tpl_top) AS melhor_template,
  (SELECT envios FROM tpl_top) AS melhor_template_envios,
  (SELECT vendas FROM tpl_top) AS melhor_template_vendas
FROM totais t;

GRANT SELECT ON public.elis_learnings_v TO authenticated;
