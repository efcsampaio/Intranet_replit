
CREATE TABLE public.retencao_final_campaigns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  observacoes text,
  aberta_em timestamptz NOT NULL DEFAULT now(),
  encerrada_em timestamptz,
  aberta_por uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  encerrada_por uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.retencao_final_campaigns TO authenticated;
GRANT ALL ON public.retencao_final_campaigns TO service_role;

ALTER TABLE public.retencao_final_campaigns ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Admin manage retencao_final_campaigns"
  ON public.retencao_final_campaigns
  FOR ALL TO authenticated
  USING (has_role(auth.uid(), 'admin'::app_role))
  WITH CHECK (has_role(auth.uid(), 'admin'::app_role));

CREATE POLICY "Cobranca/supervisor/admin read retencao_final_campaigns"
  ON public.retencao_final_campaigns
  FOR SELECT TO authenticated
  USING (
    has_role(auth.uid(), 'admin'::app_role)
    OR has_role(auth.uid(), 'cobranca'::app_role)
    OR has_role(auth.uid(), 'supervisor'::app_role)
  );

CREATE TRIGGER trg_retencao_final_campaigns_updated_at
  BEFORE UPDATE ON public.retencao_final_campaigns
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Apenas uma campanha aberta por vez
CREATE UNIQUE INDEX uniq_retencao_final_campaign_aberta
  ON public.retencao_final_campaigns ((1)) WHERE encerrada_em IS NULL;

-- Vincular alvos a campanhas
ALTER TABLE public.retencao_final_alvo
  ADD COLUMN campaign_id uuid REFERENCES public.retencao_final_campaigns(id) ON DELETE SET NULL;

CREATE INDEX idx_retencao_final_campaign ON public.retencao_final_alvo(campaign_id);

-- Cria a primeira campanha (ativa) e backfill
DO $$
DECLARE
  v_camp uuid;
BEGIN
  INSERT INTO public.retencao_final_campaigns (nome, observacoes)
  VALUES ('Campanha inicial', 'Criada automaticamente na migração de histórico de campanhas.')
  RETURNING id INTO v_camp;

  UPDATE public.retencao_final_alvo SET campaign_id = v_camp WHERE campaign_id IS NULL;
END $$;

-- Função para encerrar a campanha ativa e abrir uma nova
CREATE OR REPLACE FUNCTION public.retencao_final_close_campaign(
  _new_name text,
  _notes text DEFAULT NULL,
  _close_notes text DEFAULT NULL
)
RETURNS TABLE(closed_campaign_id uuid, new_campaign_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_active uuid;
  v_new uuid;
  v_stats jsonb;
BEGIN
  IF NOT public.has_role(v_uid, 'admin'::app_role) THEN
    RAISE EXCEPTION 'sem permissao';
  END IF;

  IF _new_name IS NULL OR length(trim(_new_name)) = 0 THEN
    RAISE EXCEPTION 'nome da nova campanha é obrigatório';
  END IF;

  SELECT id INTO v_active
  FROM public.retencao_final_campaigns
  WHERE encerrada_em IS NULL
  ORDER BY aberta_em DESC
  LIMIT 1
  FOR UPDATE;

  IF v_active IS NULL THEN
    RAISE EXCEPTION 'nenhuma campanha ativa para encerrar';
  END IF;

  SELECT jsonb_build_object(
    'total', count(*),
    'recuperado', count(*) FILTER (WHERE status = 'recuperado'),
    'perdido', count(*) FILTER (WHERE status = 'perdido'),
    'encaminhado', count(*) FILTER (WHERE status = 'encaminhado'),
    'responded', count(*) FILTER (WHERE status = 'responded'),
    'sent', count(*) FILTER (WHERE status = 'sent'),
    'ready', count(*) FILTER (WHERE status = 'ready'),
    'pending', count(*) FILTER (WHERE status = 'pending_enrichment'),
    'failed', count(*) FILTER (WHERE status IN ('failed','blacklist'))
  )
  INTO v_stats
  FROM public.retencao_final_alvo
  WHERE campaign_id = v_active;

  UPDATE public.retencao_final_campaigns
     SET encerrada_em = now(),
         encerrada_por = v_uid,
         stats = COALESCE(v_stats, '{}'::jsonb),
         observacoes = CASE
           WHEN _close_notes IS NOT NULL AND length(trim(_close_notes)) > 0
             THEN COALESCE(observacoes || E'\n\n', '') || '[Encerramento] ' || _close_notes
           ELSE observacoes
         END
   WHERE id = v_active;

  INSERT INTO public.retencao_final_campaigns (nome, observacoes, aberta_por)
  VALUES (trim(_new_name), _notes, v_uid)
  RETURNING id INTO v_new;

  RETURN QUERY SELECT v_active, v_new;
END;
$$;
