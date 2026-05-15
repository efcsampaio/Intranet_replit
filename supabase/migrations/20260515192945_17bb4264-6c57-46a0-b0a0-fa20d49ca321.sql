
ALTER TABLE public.installation_contacts
  ADD COLUMN IF NOT EXISTS anticipation_status text,
  ADD COLUMN IF NOT EXISTS anticipation_invited_at timestamptz,
  ADD COLUMN IF NOT EXISTS anticipation_responded_at timestamptz,
  ADD COLUMN IF NOT EXISTS anticipation_target_date date,
  ADD COLUMN IF NOT EXISTS anticipation_original_scheduled_at timestamptz,
  ADD COLUMN IF NOT EXISTS confirmed_keep_original boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_installation_contacts_anticipation_status
  ON public.installation_contacts(anticipation_status);

CREATE TABLE IF NOT EXISTS public.anticipation_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_date date NOT NULL,
  target_date date NOT NULL,
  weekday int NOT NULL,
  capacity int NOT NULL,
  occupied int NOT NULL,
  vacancies int NOT NULL,
  invited int NOT NULL DEFAULT 0,
  accepted int NOT NULL DEFAULT 0,
  declined int NOT NULL DEFAULT 0,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.anticipation_runs ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins/NOC can read anticipation_runs"
  ON public.anticipation_runs FOR SELECT TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role) OR has_role(auth.uid(), 'noc'::app_role));

CREATE POLICY "Admins can insert anticipation_runs"
  ON public.anticipation_runs FOR INSERT TO authenticated
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));
