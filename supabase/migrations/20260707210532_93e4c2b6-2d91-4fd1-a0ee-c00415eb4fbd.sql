
-- 1) Colunas de handoff em atlas_opportunities
ALTER TABLE public.atlas_opportunities
  ADD COLUMN IF NOT EXISTS handoff_conversation_id uuid,
  ADD COLUMN IF NOT EXISTS handoff_briefing text,
  ADD COLUMN IF NOT EXISTS handoff_summary text,
  ADD COLUMN IF NOT EXISTS handoff_intent text,
  ADD COLUMN IF NOT EXISTS handoff_suggested_plan text,
  ADD COLUMN IF NOT EXISTS handoff_assigned_to uuid,
  ADD COLUMN IF NOT EXISTS closed_by_agent uuid,
  ADD COLUMN IF NOT EXISTS closed_note text;

CREATE INDEX IF NOT EXISTS idx_atlas_opps_handoff_conv
  ON public.atlas_opportunities(handoff_conversation_id)
  WHERE handoff_conversation_id IS NOT NULL;

-- 2) Trigger: reage a mudanças em whatsapp_conversations e sincroniza atlas_opportunities
CREATE OR REPLACE FUNCTION public.sync_atlas_opp_from_wa_conv()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_opp_id bigint;
  v_new_status text;
BEGIN
  IF NEW.queue_key IS DISTINCT FROM 'comercial' THEN
    RETURN NEW;
  END IF;

  SELECT id INTO v_opp_id
  FROM public.atlas_opportunities
  WHERE handoff_conversation_id = NEW.id
  LIMIT 1;

  IF v_opp_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Fechamento: outcome transita de NULL -> valor
  IF NEW.outcome IS NOT NULL AND OLD.outcome IS DISTINCT FROM NEW.outcome THEN
    IF lower(NEW.outcome) IN ('fechou','venda','convertido','cliente','ganhou','win') THEN
      v_new_status := 'CLIENTE';
      UPDATE public.atlas_opportunities
        SET status = v_new_status,
            converted_at = COALESCE(converted_at, now()),
            closed_by_agent = NEW.closed_by,
            closed_note = NEW.closing_note,
            updated_at = now()
      WHERE id = v_opp_id;
    ELSIF lower(NEW.outcome) IN ('perdeu','desistiu','sem_interesse','lost','recusou') THEN
      UPDATE public.atlas_opportunities
        SET status = 'PERDIDO_K2TALKS',
            closed_by_agent = NEW.closed_by,
            closed_note = NEW.closing_note,
            updated_at = now()
      WHERE id = v_opp_id;
    ELSE
      UPDATE public.atlas_opportunities
        SET closed_by_agent = NEW.closed_by,
            closed_note = NEW.closing_note,
            updated_at = now()
      WHERE id = v_opp_id;
    END IF;

    INSERT INTO public.atlas_timeline_events (opportunity_id, event_type, payload, created_at)
    VALUES (v_opp_id, 'k2talks_closed',
      jsonb_build_object('outcome', NEW.outcome, 'closed_by', NEW.closed_by, 'note', NEW.closing_note),
      now());

    RETURN NEW;
  END IF;

  -- Atendente assumiu (assigned_to passou a não-nulo)
  IF NEW.assigned_to IS NOT NULL AND OLD.assigned_to IS DISTINCT FROM NEW.assigned_to THEN
    UPDATE public.atlas_opportunities
      SET status = CASE
            WHEN status IN ('CLIENTE','PERDIDO_K2TALKS') THEN status
            ELSE 'EM_ATENDIMENTO_K2TALKS'
          END,
          handoff_assigned_to = NEW.assigned_to,
          updated_at = now()
    WHERE id = v_opp_id;

    INSERT INTO public.atlas_timeline_events (opportunity_id, event_type, payload, created_at)
    VALUES (v_opp_id, 'k2talks_assumed',
      jsonb_build_object('agent', NEW.assigned_to),
      now());
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_atlas_opp_from_wa_conv ON public.whatsapp_conversations;
CREATE TRIGGER trg_sync_atlas_opp_from_wa_conv
AFTER UPDATE ON public.whatsapp_conversations
FOR EACH ROW
EXECUTE FUNCTION public.sync_atlas_opp_from_wa_conv();
