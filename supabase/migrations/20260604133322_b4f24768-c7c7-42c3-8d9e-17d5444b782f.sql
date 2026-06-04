ALTER TABLE public.retencao_final_alvo
  ADD COLUMN IF NOT EXISTS handoff_sent_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS handoff_briefing TEXT;