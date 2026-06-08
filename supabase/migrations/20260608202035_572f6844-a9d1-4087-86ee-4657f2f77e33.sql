
-- Backfill 1: campanhas já marcadas como sem_interesse mas ainda "ativas"
UPDATE public.churn_campaigns
   SET campaign_lifecycle = 'encerrada',
       updated_at = now()
 WHERE campaign_lifecycle = 'ativa'
   AND status_winback = 'sem_interesse';

-- Backfill 2: campanhas que deveriam ter sido marcadas como sem_interesse
-- (>=2 tentativas, sem resposta, último contato há mais de 48h)
UPDATE public.churn_campaigns
   SET status_winback = 'sem_interesse',
       campaign_lifecycle = 'encerrada',
       winback_note = COALESCE(winback_note, 'Encerrada automaticamente: sem resposta após 2º disparo (>48h).'),
       updated_at = now()
 WHERE campaign_lifecycle = 'ativa'
   AND status_winback = 'acionado'
   AND total_tentativas >= 2
   AND responded_at IS NULL
   AND ultimo_contato_em < now() - interval '48 hours';
