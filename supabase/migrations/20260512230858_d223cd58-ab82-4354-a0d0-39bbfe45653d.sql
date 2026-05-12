
ALTER TABLE public.ixc_churn_filter_options
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

DELETE FROM public.ixc_churn_filter_options WHERE kind = 'reason';

INSERT INTO public.ixc_churn_filter_options (kind, key, label, color, sort_order, last_seen_at) VALUES
  ('reason', 'ixc_5',  'Insatisfação - Qualidade do serviço',           NULL,  1, now()),
  ('reason', 'ixc_20', 'Contratou outro Provedor com combo',            NULL,  2, now()),
  ('reason', 'ixc_13', 'Problemas Pessoais',                            NULL,  3, now()),
  ('reason', 'ixc_12', 'Problemas Financeiros',                         NULL,  4, now()),
  ('reason', 'ixc_11', 'Contratou outro Provedor com melhor custo',     NULL,  5, now()),
  ('reason', 'ixc_18', 'Insatisfação - Processos ADM''s ou Atendimento',NULL,  6, now()),
  ('reason', 'ixc_22', 'Inadimplência - Problemas Financeiros',         NULL,  7, now()),
  ('reason', 'ixc_24', 'Insatisfação - Reajuste',                       NULL,  8, now()),
  ('reason', 'ixc_30', 'Insatisfação - Custos Atuais',                  NULL,  9, now()),
  ('reason', 'ixc_7',  'Mudança de endereço - Não temos cobertura',     NULL, 10, now()),
  ('reason', 'ixc_21', 'Mudança de endereço - Não atendemos',           NULL, 11, now()),
  ('reason', 'ixc_15', 'Insatisfação com velocidade',                   NULL, 12, now()),
  ('reason', 'ixc_16', 'Insatisfação com falta de acesso',              NULL, 13, now()),
  ('reason', 'ixc_10', 'Insatisfação com IPTV ou Streaming',            NULL, 14, now()),
  ('reason', 'ixc_17', 'Insatisfação com jogos online',                 NULL, 15, now()),
  ('reason', 'ixc_9',  'Inadimplência - Sumiu',                         NULL, 16, now()),
  ('reason', 'ixc_8',  'Inadimplência - Pré-Pago',                      NULL, 17, now()),
  ('reason', 'ixc_6',  'Cancelamento prazo de sete dias',               NULL, 18, now()),
  ('reason', 'ixc_1',  'Alteração de contrato - Financeiro',            NULL, 19, now()),
  ('reason', 'ixc_3',  'Troca de Titularidade',                         NULL, 20, now()),
  ('reason', 'ixc_23', 'Titular faleceu',                               NULL, 21, now()),
  ('reason', 'ixc_28', 'Limpeza da base',                               NULL, 22, now()),
  ('reason', 'ixc_25', 'Desligamento (25)',                             NULL, 23, now()),
  ('reason', 'ixc_26', 'Desligamento (26)',                             NULL, 24, now()),
  ('reason', 'ixc_27', 'Desligamento (27)',                             NULL, 25, now());
