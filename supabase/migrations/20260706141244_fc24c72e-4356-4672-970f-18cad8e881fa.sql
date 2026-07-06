
CREATE TABLE public.datastone_query_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  provider text NOT NULL DEFAULT 'datastone',
  ceps text[] NOT NULL DEFAULT '{}',
  bbox jsonb,
  leads_returned int NOT NULL DEFAULT 0,
  unique_addresses int NOT NULL DEFAULT 0,
  removed_by_active_client int NOT NULL DEFAULT 0,
  duration_ms int NOT NULL DEFAULT 0,
  http_status int,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT ON public.datastone_query_log TO authenticated;
GRANT ALL ON public.datastone_query_log TO service_role;

ALTER TABLE public.datastone_query_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "atlas_can_read_datastone_log"
ON public.datastone_query_log
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND (
        (p.extra_sidebar_items IS NOT NULL AND 'atlas' = ANY(p.extra_sidebar_items))
        OR p.role = 'admin'
      )
  )
);

CREATE POLICY "atlas_can_insert_datastone_log"
ON public.datastone_query_log
FOR INSERT
TO authenticated
WITH CHECK (
  requester_id = auth.uid() AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid()
      AND (
        (p.extra_sidebar_items IS NOT NULL AND 'atlas' = ANY(p.extra_sidebar_items))
        OR p.role = 'admin'
      )
  )
);

CREATE INDEX idx_datastone_log_created ON public.datastone_query_log (created_at DESC);
