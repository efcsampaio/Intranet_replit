
-- Dispatch Calendar — Etapa 1
CREATE TABLE IF NOT EXISTS public.dispatch_calendar_schedule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_key text NOT NULL,
  scheduled_date date NOT NULL,
  cap integer NOT NULL DEFAULT 0,
  window_start time NOT NULL DEFAULT '08:00',
  window_end time NOT NULL DEFAULT '18:00',
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','running','done','paused','skipped')),
  auto_generated boolean NOT NULL DEFAULT false,
  source_schedule_id uuid REFERENCES public.dispatch_calendar_schedule(id) ON DELETE SET NULL,
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_key, scheduled_date)
);
CREATE INDEX IF NOT EXISTS idx_dcs_date ON public.dispatch_calendar_schedule(scheduled_date);
CREATE INDEX IF NOT EXISTS idx_dcs_campaign ON public.dispatch_calendar_schedule(campaign_key);

GRANT SELECT ON public.dispatch_calendar_schedule TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.dispatch_calendar_schedule TO authenticated;
GRANT ALL ON public.dispatch_calendar_schedule TO service_role;
ALTER TABLE public.dispatch_calendar_schedule ENABLE ROW LEVEL SECURITY;

CREATE POLICY "authenticated read schedule" ON public.dispatch_calendar_schedule
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "admins manage schedule" ON public.dispatch_calendar_schedule
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TABLE IF NOT EXISTS public.dispatch_calendar_reschedule_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_key text NOT NULL,
  trigger text NOT NULL CHECK (trigger IN ('sem_interacao','interagiu_sem_conversao','falha_temp')),
  offset_days integer NOT NULL DEFAULT 7,
  max_retries integer NOT NULL DEFAULT 2,
  target_mailling text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_key, trigger)
);
GRANT SELECT ON public.dispatch_calendar_reschedule_rules TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.dispatch_calendar_reschedule_rules TO authenticated;
GRANT ALL ON public.dispatch_calendar_reschedule_rules TO service_role;
ALTER TABLE public.dispatch_calendar_reschedule_rules ENABLE ROW LEVEL SECURITY;

CREATE POLICY "authenticated read rules" ON public.dispatch_calendar_reschedule_rules
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "admins manage rules" ON public.dispatch_calendar_reschedule_rules
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

CREATE TABLE IF NOT EXISTS public.dispatch_calendar_lead_carryover (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_key text NOT NULL,
  lead_ref jsonb NOT NULL DEFAULT '{}'::jsonb,
  from_date date NOT NULL,
  to_date date NOT NULL,
  reason text NOT NULL,
  mailling text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_dclc_to_date ON public.dispatch_calendar_lead_carryover(to_date, campaign_key);
GRANT SELECT ON public.dispatch_calendar_lead_carryover TO authenticated;
GRANT ALL ON public.dispatch_calendar_lead_carryover TO service_role;
ALTER TABLE public.dispatch_calendar_lead_carryover ENABLE ROW LEVEL SECURITY;
CREATE POLICY "authenticated read carryover" ON public.dispatch_calendar_lead_carryover
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "admins manage carryover" ON public.dispatch_calendar_lead_carryover
  FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- updated_at trigger
CREATE OR REPLACE FUNCTION public.dispatch_calendar_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END;
$$;

CREATE TRIGGER trg_dcs_updated BEFORE UPDATE ON public.dispatch_calendar_schedule
  FOR EACH ROW EXECUTE FUNCTION public.dispatch_calendar_touch_updated_at();
CREATE TRIGGER trg_dcr_updated BEFORE UPDATE ON public.dispatch_calendar_reschedule_rules
  FOR EACH ROW EXECUTE FUNCTION public.dispatch_calendar_touch_updated_at();

-- Seed default reschedule rules
INSERT INTO public.dispatch_calendar_reschedule_rules (campaign_key, trigger, offset_days, max_retries, target_mailling)
VALUES
  ('renov_ia','sem_interacao',7,2,'2a_chamada'),
  ('renov_ia','interagiu_sem_conversao',3,2,'reengajamento'),
  ('lembrete_d1','sem_interacao',1,1,'d2'),
  ('k2cob_d1_d7','sem_interacao',1,6,'proximo_dia'),
  ('sorte_ultima_chamada','sem_interacao',3,1,'ultima_chance'),
  ('retencao_final','sem_interacao',2,2,'reforco'),
  ('winback','sem_interacao',15,2,'winback_v2')
ON CONFLICT (campaign_key, trigger) DO NOTHING;
