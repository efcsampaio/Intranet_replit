-- Adiciona instrução da campanha Copa do Mundo na base de conhecimento da Elis
INSERT INTO public.whatsapp_knowledge_base (source, category, title, content, active, metadata)
VALUES (
  'manual',
  'campanhas',
  'Campanha Copa do Mundo - regras de vencimento',
  $$Campanha "Copa do Mundo" - regras de vencimento

- A Copa do Mundo termina em 19/07/2026.
- Clientes que aderirem à promoção terão o primeiro boleto com vencimento em 23/07/2026 OU 30/07/2026 (escolha a data que melhor se encaixe no fluxo de cobrança do cliente).
- Esta promoção deve ser oferecida APENAS para ex-clientes (winback) que NÃO interagiram na primeira tentativa de contato (segundo disparo).
- Se o cliente responder "quero a proposta", a Elis deve iniciar o fluxo de geração de proposta com a condição de pagamento pós-Copa.
- Se o cliente responder "não", encerrar gentilmente e não voltar a contatar.
- Não mencionar essa promoção para clientes que já interagiram na primeira mensagem.$$,
  true,
  jsonb_build_object('campaign', 'copa_mundo_2026', 'audience', 'winback_segundo_disparo')
)
ON CONFLICT DO NOTHING;