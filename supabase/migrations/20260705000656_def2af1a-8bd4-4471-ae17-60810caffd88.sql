CREATE OR REPLACE FUNCTION public.lembrete_d1_em_atendimento_hoje(p_data date DEFAULT ((now() AT TIME ZONE 'America/Sao_Paulo'::text))::date)
RETURNS TABLE(
  id uuid,
  client_name text,
  phone text,
  status text,
  assigned_to uuid,
  last_message_at timestamp with time zone
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _uid uuid := auth.uid();
BEGIN
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated';
  END IF;

  IF NOT (
    public.has_role(_uid, 'admin'::app_role)
    OR public.has_role(_uid, 'cobranca'::app_role)
    OR public.has_role(_uid, 'supervisor'::app_role)
    OR public.is_k2talks_queue_member('lembrete_d1'::text)
  ) THEN
    RAISE EXCEPTION 'forbidden';
  END IF;

  RETURN QUERY
  WITH target AS (
    SELECT DISTINCT ON (a.conversation_id)
      a.conversation_id,
      a.client_name,
      a.phone,
      a.dispatched_at
    FROM public.lembrete_vencimento_alvo a
    WHERE a.data_disparo = p_data
      AND a.dispatch_status = 'sent'
      AND a.conversation_id IS NOT NULL
      AND coalesce(a.encerrado_bot, false) = false
      AND a.motivo_encerramento IS NULL
    ORDER BY a.conversation_id, a.dispatched_at DESC NULLS LAST
  ), inbound AS (
    SELECT DISTINCT wm.conversation_id
    FROM public.whatsapp_messages wm
    JOIN target t ON t.conversation_id = wm.conversation_id
    WHERE wm.role = 'user'
      AND wm.created_at >= (p_data::timestamp AT TIME ZONE 'America/Sao_Paulo')
      AND (t.dispatched_at IS NULL OR wm.created_at >= t.dispatched_at - interval '5 minutes')
  ), last_message AS (
    SELECT DISTINCT ON (wm.conversation_id)
      wm.conversation_id,
      wm.role,
      wm.created_at
    FROM public.whatsapp_messages wm
    JOIN inbound i ON i.conversation_id = wm.conversation_id
    ORDER BY wm.conversation_id, wm.created_at DESC
  )
  SELECT
    t.conversation_id AS id,
    t.client_name,
    coalesce(wc.phone, t.phone) AS phone,
    CASE WHEN coalesce(wc.human_handoff, false) THEN 'handoff' ELSE coalesce(wc.status, 'open') END AS status,
    wc.assigned_to,
    coalesce(wc.last_message_at, t.dispatched_at) AS last_message_at
  FROM target t
  JOIN inbound i ON i.conversation_id = t.conversation_id
  JOIN public.whatsapp_conversations wc ON wc.id = t.conversation_id
  JOIN last_message lm ON lm.conversation_id = t.conversation_id
  WHERE wc.queue_key = 'lembrete_d1'
    AND lower(coalesce(wc.status, 'open')) NOT IN ('closed', 'encerrada', 'encerrado', 'finalizado', 'finalizada')
    AND lm.role = 'user'
  ORDER BY coalesce(wc.last_message_at, t.dispatched_at) DESC NULLS LAST;
END;
$$;

GRANT EXECUTE ON FUNCTION public.lembrete_d1_em_atendimento_hoje(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.lembrete_d1_em_atendimento_hoje(date) TO service_role;