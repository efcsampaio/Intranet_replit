
CREATE TABLE public.lembrete_sorte_ultima_chamada_outreach (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alvo_id uuid NOT NULL REFERENCES public.lembrete_vencimento_alvo(id) ON DELETE CASCADE,
  ixc_contract_id text,
  ixc_client_id text,
  phone text NOT NULL,
  template_name text NOT NULL,
  wa_message_id text,
  wa_status text NOT NULL DEFAULT 'pending',
  wa_error text,
  conversation_id uuid,
  data_vencimento date,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (alvo_id)
);

CREATE INDEX idx_lsuc_outreach_phone ON public.lembrete_sorte_ultima_chamada_outreach(phone);
CREATE INDEX idx_lsuc_outreach_status ON public.lembrete_sorte_ultima_chamada_outreach(wa_status);
CREATE INDEX idx_lsuc_outreach_created ON public.lembrete_sorte_ultima_chamada_outreach(created_at DESC);

GRANT SELECT ON public.lembrete_sorte_ultima_chamada_outreach TO authenticated;
GRANT ALL ON public.lembrete_sorte_ultima_chamada_outreach TO service_role;

ALTER TABLE public.lembrete_sorte_ultima_chamada_outreach ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins can view lsuc outreach"
ON public.lembrete_sorte_ultima_chamada_outreach
FOR SELECT
TO authenticated
USING (public.has_role(auth.uid(), 'admin'));

CREATE POLICY "Service role manages lsuc outreach"
ON public.lembrete_sorte_ultima_chamada_outreach
FOR ALL
TO service_role
USING (true) WITH CHECK (true);
