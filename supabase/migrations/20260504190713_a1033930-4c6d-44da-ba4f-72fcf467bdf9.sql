ALTER TABLE public.churn_campaigns DROP CONSTRAINT IF EXISTS churn_campaigns_status_winback_check;
ALTER TABLE public.churn_campaigns ADD CONSTRAINT churn_campaigns_status_winback_check
  CHECK (status_winback = ANY (ARRAY['nao_acionado'::text, 'acionado'::text, 'respondeu'::text, 'interesse'::text, 'em_negociacao'::text, 'sem_interesse'::text, 'sem_resposta'::text, 'recuperado'::text]));