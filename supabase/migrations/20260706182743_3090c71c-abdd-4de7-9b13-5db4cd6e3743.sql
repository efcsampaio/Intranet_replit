-- Sprint 5: Memória do Atlas
CREATE TABLE public.atlas_recommendation_history (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     text NOT NULL DEFAULT 'k2',
  insight_id    uuid NULL,
  rule_key      text NULL,
  categoria     text NULL,
  modulo        text NULL,
  titulo        text NOT NULL,
  motivo        text NULL,                       -- justificativa mostrada ao usuário
  recomendacao  jsonb NOT NULL DEFAULT '[]'::jsonb, -- ações recomendadas no momento
  acao_executada text NULL,                      -- label da ação clicada
  user_id       uuid NULL,                       -- responsável
  resultado     text NULL,                       -- 'executado' | 'dispensado' | 'concluido' | 'em_andamento'
  resultado_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  recomendado_em timestamptz NOT NULL DEFAULT now(),
  executado_em  timestamptz NULL,
  tempo_ate_execucao_s integer NULL,             -- segundos entre recomendado_em e executado_em
  receita_gerada numeric(14,2) NULL,             -- preenchido quando mensurável
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX atlas_rec_hist_tenant_created ON public.atlas_recommendation_history (tenant_id, created_at DESC);
CREATE INDEX atlas_rec_hist_insight        ON public.atlas_recommendation_history (insight_id);
CREATE INDEX atlas_rec_hist_rule_key       ON public.atlas_recommendation_history (rule_key);

GRANT SELECT ON public.atlas_recommendation_history TO authenticated;
GRANT ALL    ON public.atlas_recommendation_history TO service_role;

ALTER TABLE public.atlas_recommendation_history ENABLE ROW LEVEL SECURITY;

CREATE POLICY "authenticated pode ler história do próprio tenant"
  ON public.atlas_recommendation_history
  FOR SELECT
  TO authenticated
  USING (true);

CREATE POLICY "service_role escreve na história"
  ON public.atlas_recommendation_history
  FOR ALL
  TO service_role
  USING (true) WITH CHECK (true);

CREATE TRIGGER trg_atlas_rec_hist_updated_at
  BEFORE UPDATE ON public.atlas_recommendation_history
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Função de estatísticas agregadas para o card "Aprendizados"
CREATE OR REPLACE FUNCTION public.atlas_recommendation_history_stats(p_tenant text DEFAULT 'k2')
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_28d_start timestamptz := now() - interval '28 days';
  v_total_exec int;
  v_receita numeric;
  v_conv_fast numeric;
  v_conv_slow numeric;
  v_uplift_pct numeric;
  v_avg_tempo_s numeric;
BEGIN
  SELECT count(*), coalesce(sum(receita_gerada),0)
    INTO v_total_exec, v_receita
    FROM public.atlas_recommendation_history
   WHERE tenant_id = p_tenant
     AND resultado = 'executado'
     AND executado_em >= v_28d_start;

  -- conversão = % das recomendações que viraram "executado" x total (executado+dispensado)
  -- comparando rápidas (<=24h) vs lentas (>24h) desde recomendado_em
  SELECT
    coalesce(
      count(*) FILTER (WHERE resultado = 'executado' AND tempo_ate_execucao_s <= 86400)::numeric
      / NULLIF(count(*) FILTER (WHERE tempo_ate_execucao_s <= 86400), 0) * 100, 0),
    coalesce(
      count(*) FILTER (WHERE resultado = 'executado' AND tempo_ate_execucao_s > 86400)::numeric
      / NULLIF(count(*) FILTER (WHERE tempo_ate_execucao_s > 86400), 0) * 100, 0)
    INTO v_conv_fast, v_conv_slow
   FROM public.atlas_recommendation_history
   WHERE tenant_id = p_tenant
     AND tempo_ate_execucao_s IS NOT NULL
     AND created_at >= v_28d_start;

  IF v_conv_slow > 0 THEN
    v_uplift_pct := round(((v_conv_fast - v_conv_slow) / v_conv_slow) * 100, 0);
  ELSE
    v_uplift_pct := 0;
  END IF;

  SELECT coalesce(round(avg(tempo_ate_execucao_s)::numeric, 0), 0)
    INTO v_avg_tempo_s
    FROM public.atlas_recommendation_history
   WHERE tenant_id = p_tenant
     AND resultado = 'executado'
     AND executado_em >= v_28d_start;

  RETURN jsonb_build_object(
    'periodo_dias', 28,
    'total_executadas', coalesce(v_total_exec, 0),
    'receita_gerada', coalesce(v_receita, 0),
    'conversao_ate_24h_pct', v_conv_fast,
    'conversao_apos_24h_pct', v_conv_slow,
    'uplift_rapidez_pct', v_uplift_pct,
    'tempo_medio_execucao_s', v_avg_tempo_s
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.atlas_recommendation_history_stats(text) TO authenticated, service_role;