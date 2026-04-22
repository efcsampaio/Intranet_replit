CREATE TABLE public.liquidez_goals (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL,
  goal_value NUMERIC NOT NULL DEFAULT 0,
  created_by UUID,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE (year, month)
);

ALTER TABLE public.liquidez_goals ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Authenticated can read liquidez_goals"
ON public.liquidez_goals FOR SELECT TO authenticated USING (true);

CREATE POLICY "Admin can insert liquidez_goals"
ON public.liquidez_goals FOR INSERT TO authenticated WITH CHECK (is_admin(auth.uid()));

CREATE POLICY "Admin can update liquidez_goals"
ON public.liquidez_goals FOR UPDATE TO authenticated USING (is_admin(auth.uid()));

CREATE POLICY "Admin can delete liquidez_goals"
ON public.liquidez_goals FOR DELETE TO authenticated USING (is_admin(auth.uid()));

CREATE TRIGGER update_liquidez_goals_updated_at
BEFORE UPDATE ON public.liquidez_goals
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();