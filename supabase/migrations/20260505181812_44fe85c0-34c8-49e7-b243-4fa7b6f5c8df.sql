
CREATE TABLE IF NOT EXISTS public.ixc_churn_filter_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('profile','reason')),
  key text NOT NULL,
  label text NOT NULL,
  color text,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, key)
);

ALTER TABLE public.ixc_churn_filter_options ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins read filter options"
ON public.ixc_churn_filter_options FOR SELECT TO authenticated
USING (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins insert filter options"
ON public.ixc_churn_filter_options FOR INSERT TO authenticated
WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Admins update filter options"
ON public.ixc_churn_filter_options FOR UPDATE TO authenticated
USING (has_role(auth.uid(), 'admin'::app_role))
WITH CHECK (has_role(auth.uid(), 'admin'::app_role));
