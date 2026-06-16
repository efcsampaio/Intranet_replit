CREATE TABLE public.k2cob_payment_checks (
  conversation_id uuid PRIMARY KEY REFERENCES public.k2cob_conversations(id) ON DELETE CASCADE,
  checked_at timestamptz NOT NULL DEFAULT now(),
  check_count integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT ON public.k2cob_payment_checks TO authenticated;
GRANT ALL ON public.k2cob_payment_checks TO service_role;

ALTER TABLE public.k2cob_payment_checks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "k2cob_payment_checks_service_all"
ON public.k2cob_payment_checks FOR ALL
TO service_role
USING (true) WITH CHECK (true);

CREATE POLICY "k2cob_payment_checks_auth_read"
ON public.k2cob_payment_checks FOR SELECT
TO authenticated
USING (true);

CREATE INDEX idx_k2cob_payment_checks_checked_at
  ON public.k2cob_payment_checks (checked_at);

-- Trigger updated_at (reusa função padrão se existir)
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER update_k2cob_payment_checks_updated_at
BEFORE UPDATE ON public.k2cob_payment_checks
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- DELIBERADAMENTE NÃO adicionar à publication supabase_realtime.
-- Esta tabela existe justamente para evitar o fire-storm de realtime causado
-- por updates em k2cob_conversations.payment_checked_at.