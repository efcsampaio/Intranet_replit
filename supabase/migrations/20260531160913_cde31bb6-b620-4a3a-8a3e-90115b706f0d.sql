
-- Bucket helper
CREATE OR REPLACE FUNCTION public.k2cob_bucket_key(p_status text, p_dias int)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_status='bloqueio_auto' THEN
      CASE WHEN COALESCE(p_dias,0) > 60 THEN 'bloq_mais_60'
           WHEN p_dias >= 31 THEN 'bloq_31_60'
           WHEN p_dias >= 21 THEN 'bloq_21_30'
           WHEN p_dias >= 11 THEN 'bloq_11_20'
           ELSE 'bloq_ate_10' END
    WHEN p_status='em_atraso' THEN
      CASE WHEN COALESCE(p_dias,0) >= 7 THEN 'atr_7_10' ELSE 'atr_ate_7' END
    ELSE NULL
  END
$$;

CREATE OR REPLACE FUNCTION public.k2cob_bucket_order(p_key text)
RETURNS int LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_key
    WHEN 'atr_ate_7'   THEN 1
    WHEN 'atr_7_10'    THEN 2
    WHEN 'bloq_ate_10' THEN 3
    WHEN 'bloq_11_20'  THEN 4
    WHEN 'bloq_21_30'  THEN 5
    WHEN 'bloq_31_60'  THEN 6
    WHEN 'bloq_mais_60' THEN 7
    ELSE 0 END
$$;

-- 1) Outreach: 1 linha por mensagem outbound de cobrança
CREATE TABLE public.k2cob_outreach (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ixc_contract_id text NOT NULL,
  ixc_client_id text,
  conversation_id uuid REFERENCES public.k2cob_conversations(id) ON DELETE SET NULL,
  message_id uuid REFERENCES public.k2cob_messages(id) ON DELETE SET NULL,
  wa_message_id text,
  bucket_key text NOT NULL,
  status_label_at_send text NOT NULL,
  dias_atraso_at_send int,
  sent_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  read_at timestamptz,
  replied_at timestamptz
);
CREATE INDEX idx_k2cob_outreach_bucket_sent ON public.k2cob_outreach (bucket_key, sent_at DESC);
CREATE INDEX idx_k2cob_outreach_contract ON public.k2cob_outreach (ixc_contract_id, sent_at DESC);
CREATE INDEX idx_k2cob_outreach_wa ON public.k2cob_outreach (wa_message_id);

GRANT SELECT ON public.k2cob_outreach TO authenticated;
GRANT ALL ON public.k2cob_outreach TO service_role;
ALTER TABLE public.k2cob_outreach ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Cobranca/admin read outreach" ON public.k2cob_outreach FOR SELECT TO authenticated
  USING (has_role(auth.uid(),'admin'::app_role) OR has_role(auth.uid(),'cobranca'::app_role));

-- 2) Snapshots diários para detectar evolução
CREATE TABLE public.k2cob_carteira_snapshots (
  snapshot_date date NOT NULL,
  ixc_contract_id text NOT NULL,
  status_label text NOT NULL,
  dias_atraso int,
  bucket_key text NOT NULL,
  valor_em_aberto numeric(12,2),
  PRIMARY KEY (snapshot_date, ixc_contract_id)
);
CREATE INDEX idx_k2cob_snap_date ON public.k2cob_carteira_snapshots (snapshot_date DESC);
CREATE INDEX idx_k2cob_snap_contract ON public.k2cob_carteira_snapshots (ixc_contract_id);

GRANT SELECT ON public.k2cob_carteira_snapshots TO authenticated;
GRANT ALL ON public.k2cob_carteira_snapshots TO service_role;
ALTER TABLE public.k2cob_carteira_snapshots ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Cobranca/admin read snapshots" ON public.k2cob_carteira_snapshots FOR SELECT TO authenticated
  USING (has_role(auth.uid(),'admin'::app_role) OR has_role(auth.uid(),'cobranca'::app_role));

-- 3) Trigger: quando inbound chega, marca replied_at no outreach mais recente da conversa
CREATE OR REPLACE FUNCTION public.tg_k2cob_mark_reply() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.direction = 'inbound' THEN
    UPDATE public.k2cob_outreach
       SET replied_at = COALESCE(replied_at, NEW.created_at)
     WHERE conversation_id = NEW.conversation_id
       AND replied_at IS NULL
       AND sent_at <= NEW.created_at
       AND NEW.created_at - sent_at < interval '30 days';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_k2cob_mark_reply ON public.k2cob_messages;
CREATE TRIGGER trg_k2cob_mark_reply AFTER INSERT ON public.k2cob_messages
FOR EACH ROW EXECUTE FUNCTION public.tg_k2cob_mark_reply();

-- 4) RPC funil 30 dias por bucket
CREATE OR REPLACE FUNCTION public.k2cob_funnel_30d()
RETURNS TABLE (
  bucket_key text,
  acionados int,
  interagiram int,
  solucionados int,
  evoluiram int
) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH ou AS (
    SELECT o.*, 
           c.status_label AS cur_status,
           c.dias_atraso  AS cur_dias,
           public.k2cob_bucket_key(c.status_label, c.dias_atraso) AS cur_bucket
      FROM public.k2cob_outreach o
      LEFT JOIN public.k2cob_contratos_alvo c ON c.ixc_contract_id = o.ixc_contract_id
     WHERE o.sent_at >= now() - interval '30 days'
  )
  SELECT
    bucket_key,
    COUNT(DISTINCT ixc_contract_id) FILTER (WHERE delivered_at IS NOT NULL)::int AS acionados,
    COUNT(DISTINCT ixc_contract_id) FILTER (WHERE replied_at IS NOT NULL)::int   AS interagiram,
    COUNT(DISTINCT ixc_contract_id) FILTER (WHERE cur_status IS NULL)::int       AS solucionados,
    COUNT(DISTINCT ixc_contract_id) FILTER (
      WHERE cur_bucket IS NOT NULL
        AND public.k2cob_bucket_order(cur_bucket) > public.k2cob_bucket_order(bucket_key)
    )::int AS evoluiram
  FROM ou
  GROUP BY bucket_key;
$$;
