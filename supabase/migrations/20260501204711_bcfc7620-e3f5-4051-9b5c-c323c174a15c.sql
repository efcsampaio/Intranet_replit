-- Ampliar whatsapp_settings
ALTER TABLE public.whatsapp_settings
  ADD COLUMN IF NOT EXISTS message_template TEXT NOT NULL DEFAULT 'Olá {{name}}! Vi que seu teste indicou {{download}} Mbps no provedor {{provider}}. Posso te mostrar como melhorar?',
  ADD COLUMN IF NOT EXISTS cooldown_days INTEGER NOT NULL DEFAULT 7,
  ADD COLUMN IF NOT EXISTS score_threshold INTEGER NOT NULL DEFAULT 70,
  ADD COLUMN IF NOT EXISTS auto_send_enabled BOOLEAN NOT NULL DEFAULT false;

-- Garante uma linha singleton para o frontend ler
INSERT INTO public.whatsapp_settings (id)
SELECT gen_random_uuid()
WHERE NOT EXISTS (SELECT 1 FROM public.whatsapp_settings);

-- mode em outreach
ALTER TABLE public.whatsapp_outreach
  ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'manual';

-- Tabela de log de queries IXC
CREATE TABLE IF NOT EXISTS public.ixc_query_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action TEXT NOT NULL,
  ok BOOLEAN NOT NULL DEFAULT true,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ixc_query_log_created ON public.ixc_query_log(created_at DESC);
ALTER TABLE public.ixc_query_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can read ixc_query_log" ON public.ixc_query_log
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'::app_role));
CREATE POLICY "Admins can insert ixc_query_log" ON public.ixc_query_log
  FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'::app_role));