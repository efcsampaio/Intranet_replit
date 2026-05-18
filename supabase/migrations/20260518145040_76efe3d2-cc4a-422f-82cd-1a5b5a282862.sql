CREATE TABLE IF NOT EXISTS public.clientes_ixc (
  id_cliente        bigint PRIMARY KEY,
  nome              text,
  endereco          text,
  logradouro        text,
  numero            text,
  bairro            text,
  cidade            text,
  id_contrato       bigint,
  login_pppoe       text,
  prefixo_nap       text,
  status_internet   text,
  status_cliente    text,
  data_ativacao     date,
  data_cancelamento date,
  sync_em           timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_clientes_ixc_prefixo_nap ON public.clientes_ixc (prefixo_nap);
CREATE INDEX IF NOT EXISTS idx_clientes_ixc_status_internet ON public.clientes_ixc (status_internet);
CREATE INDEX IF NOT EXISTS idx_clientes_ixc_login ON public.clientes_ixc (login_pppoe);

ALTER TABLE public.clientes_ixc ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admins manage clientes_ixc"
ON public.clientes_ixc
FOR ALL
TO authenticated
USING (has_role(auth.uid(), 'admin'::app_role))
WITH CHECK (has_role(auth.uid(), 'admin'::app_role));