
CREATE TABLE public.k2cob_auto_dispatch_config (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enabled boolean NOT NULL DEFAULT false,
  per_round jsonb NOT NULL DEFAULT '{"atr_ate_7":10,"atr_7_10":8,"bloq_11_20":5,"bloq_21_30":4,"bloq_31_60":3,"bloq_mais_60":2}'::jsonb,
  hour_start int NOT NULL DEFAULT 9,
  hour_end int NOT NULL DEFAULT 17,
  weekdays int[] NOT NULL DEFAULT '{1,2,3,4,5}',
  last_run_at timestamptz,
  last_run_summary jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

GRANT SELECT, INSERT, UPDATE ON public.k2cob_auto_dispatch_config TO authenticated;
GRANT ALL ON public.k2cob_auto_dispatch_config TO service_role;

ALTER TABLE public.k2cob_auto_dispatch_config ENABLE ROW LEVEL SECURITY;

CREATE POLICY "k2cob_auto_dispatch_config read auth"
  ON public.k2cob_auto_dispatch_config FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "k2cob_auto_dispatch_config admin write"
  ON public.k2cob_auto_dispatch_config FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

INSERT INTO public.k2cob_auto_dispatch_config (enabled) VALUES (false);
