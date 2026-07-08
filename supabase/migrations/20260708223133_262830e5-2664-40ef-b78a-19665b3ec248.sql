
CREATE OR REPLACE FUNCTION public.sync_lembrete_d1_calendar()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Insere datas novas que ainda não existem no calendário
  INSERT INTO public.dispatch_calendar_schedule
    (campaign_key, scheduled_date, cap, window_start, window_end, status, auto_generated, notes)
  SELECT
    'lembrete_d1',
    a.data_disparo,
    COUNT(*)::int,
    '10:00'::time,
    '19:00'::time,
    'planned',
    true,
    'Auto-espelhado do sync (lembrete_vencimento_alvo).'
  FROM public.lembrete_vencimento_alvo a
  WHERE a.data_disparo >= CURRENT_DATE
  GROUP BY a.data_disparo
  ON CONFLICT (campaign_key, scheduled_date) DO NOTHING;

  -- Atualiza cap das entradas ainda 'planned' (respeita running/done/paused/skipped)
  UPDATE public.dispatch_calendar_schedule s
  SET cap = c.total,
      updated_at = now(),
      notes = CASE
        WHEN s.auto_generated OR s.notes LIKE 'Auto-%'
          THEN 'Auto-espelhado do sync (lembrete_vencimento_alvo).'
        ELSE s.notes
      END
  FROM (
    SELECT data_disparo, COUNT(*)::int AS total
    FROM public.lembrete_vencimento_alvo
    WHERE data_disparo >= CURRENT_DATE
    GROUP BY data_disparo
  ) c
  WHERE s.campaign_key = 'lembrete_d1'
    AND s.scheduled_date = c.data_disparo
    AND s.status = 'planned'
    AND s.cap IS DISTINCT FROM c.total;
END;
$$;

GRANT EXECUTE ON FUNCTION public.sync_lembrete_d1_calendar() TO authenticated, service_role;

-- Trigger statement-level: refresca sempre que a tabela de alvos muda
CREATE OR REPLACE FUNCTION public.trg_sync_lembrete_d1_calendar()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.sync_lembrete_d1_calendar();
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS lembrete_vencimento_alvo_mirror_calendar ON public.lembrete_vencimento_alvo;
CREATE TRIGGER lembrete_vencimento_alvo_mirror_calendar
AFTER INSERT OR UPDATE OF data_disparo OR DELETE
ON public.lembrete_vencimento_alvo
FOR EACH STATEMENT
EXECUTE FUNCTION public.trg_sync_lembrete_d1_calendar();

-- Roda uma vez agora para popular tudo que já existe
SELECT public.sync_lembrete_d1_calendar();
