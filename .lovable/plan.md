
# Campanha "Lembrete D-1" + Sorteio Adimplentes

## Visão geral

1. **Segundo número WhatsApp** dentro da WABA "K2 Network", exclusivo para lembrete de vencimento (~23k contratos/mês em 5 datas). Compartilha o limite de 100k/dia da WABA sem interferir no número do OPA/IXC.
2. **Template HSM** (você já vai criar) disparado **exatamente 1 dia antes** do vencimento, com botão **"Receber PIX"**, **"Não reconheço"** e **"Falar com atendente"**.
3. **IA de triagem** (nova persona, ex.: *Sofia*) responde as interações, envia PIX na hora e roteia para K2Cob (cobrança) ou fila Suporte (problema técnico) quando não conseguir resolver.
4. **Campanha "Pague em Dia & Concorra"**: cada mês pago em dia gera vouchers cumulativos para sorteio mensal de PIX. Menção do voucher entra no próprio template.

---

## Etapas de implementação

### 1. Infra do segundo número
- Cadastrar o novo `phone_number_id` na WABA K2 Network (feito no BSP/Meta Business).
- Adicionar secrets: `WHATSAPP_LEMBRETE_PHONE_ID`, `WHATSAPP_LEMBRETE_DISPLAY_NUMBER`. Token da WABA é o mesmo (`WHATSAPP_CLOUD_TOKEN`).
- Estender `_shared/whatsapp-cloud.ts` para aceitar `phone_id` override em `sendTemplate` / `sendMessage` (default continua o número atual). Sem quebrar chamadas existentes.
- **Webhook único**: o webhook da Meta continua o mesmo (`whatsapp-webhook`). Adicionar roteamento por `metadata.phone_number_id` recebido no payload → decide se é fluxo K2Cob/K2Talks já existente ou o novo fluxo Lembrete D-1.

### 2. Template HSM (você aprova na Meta)
Sugestão de estrutura para eu já parametrizar no código:
- Nome: `lembrete_vencimento_d1`
- Vars: `{{1}}` nome, `{{2}}` valor, `{{3}}` data venc., `{{4}}` nº vouchers acumulados
- Botões (quick reply): `Receber PIX` · `Não reconheço` · `Falar com atendente`

Me confirme os nomes exatos dos botões e o corpo final quando aprovar.

### 3. Schedule dos disparos (D-1)
- Nova tabela `lembrete_vencimento_alvo` (snapshot diário puxado do IXC de títulos com `data_vencimento = hoje+1` e status em aberto). Campos: `id, ixc_client_id, ixc_contract_id, phone, client_name, valor, data_vencimento, vouchers_ate_o_mes, dispatch_status, wa_message_id, created_at`.
- Nova tabela `lembrete_vencimento_outreach` (log de envios) — mesmo padrão de `k2cob_outreach`.
- Edge function `lembrete-vencimento-sync` — roda 1x/dia (cron 06:00) para popular o alvo.
- Edge function `lembrete-vencimento-dispatch` — roda em batches de 40 msg/min (respeita rate limit da WABA) entre 08h e 18h. Filtra `crm_blacklist`, opt-out, contratos já cobertos por K2Cob (evita conflito de mensagens).

### 4. IA de triagem (persona "Sofia")
- Nova função `lembrete-vencimento-ai-respond` (padrão da Cecília). Persona objetiva: confirma dívida, envia PIX (reaproveita `ixc-pix.ts`), informa sobre sorteio.
- Tools:
  - `enviar_pix(contract_id)` — gera EMV via IXC.
  - `handoff_cobranca()` → move conversa para fila K2Cob (`assigned_queue = 'k2cob'`) com nota interna.
  - `handoff_suporte()` → move para fila Suporte do K2Talks.
  - `escalar_humano()` — só em impasse.
- Botão **"Receber PIX"** dispara direto o EMV (sem passar pela LLM) — mesmo padrão do K2Cob atual.
- Cliente que não interage em 24h: encerra silencioso; a IA não persegue (D-1 é evento único).

### 5. Fila `lembrete_d1` no K2Talks
- Nova fila para visibilidade das conversas em andamento. Cards padrão: Disparados, Interagiram, PIX enviado, Pago, Handoff cobrança, Handoff suporte, Encerrados.
- Reutiliza `QueueBucketModal` com paginação/busca já implementados.
- Notificação push para admins quando taxa de handoff-suporte ultrapassar limiar (indica problema massivo de rede).

### 6. Campanha "Pague em Dia & Concorra"
- Tabela `adimplente_vouchers`: `user_id_ixc, contract_id, mes_referencia (YYYY-MM), qtd_vouchers, pago_em_dia (bool), created_at`.
- Job mensal (dia 1º): varre títulos do mês anterior e credita **1 voucher acumulado + bônus de streak** (ex.: +1 por mês consecutivo em dia) para cada contrato pago até o vencimento.
- Tabela `adimplente_sorteios`: `mes_referencia, ganhador_contract_id, valor_pix, sorteado_em`.
- Edge function `adimplente-sortear` (manual/admin) — escolhe ganhador ponderado pela soma de vouchers do contrato.
- **Cronograma da comunicação**:
  - No template D-1: linha "🎁 Pagando em dia você concorre a R$X — você tem {{4}} vouchers acumulados".
  - Após confirmação de pagamento (via watcher existente do K2Cob): mensagem opcional "Recebemos seu pagamento! +1 voucher para o sorteio de {{mes}}".
  - No dia do sorteio: envio HSM ao ganhador + post interno para admins.

### 7. Roteamento de webhook (crítico)
Toda mensagem recebida pela Meta chega no mesmo `whatsapp-webhook`. Nova regra logo no início:

```text
if metadata.phone_number_id == WHATSAPP_LEMBRETE_PHONE_ID:
    → lembrete-vencimento-ai-respond
else if número do OPA/IXC:
    → repassar payload para webhook do OPA (fan-out opcional futuro)
else:
    → fluxo atual (K2Talks/K2Cob/Cecília)
```

Isso isola completamente o novo número dos fluxos existentes.

---

## Perguntas antes de implementar

1. **Datas de vencimento**: você citou 5 datas (5, 10, 15, 23, 30). Confirmo D-1 para todas (então disparos nos dias 4, 9, 14, 22 e 29)?
2. **Valor do sorteio mensal**: valor fixo (ex.: R$ 500) ou percentual da arrecadação? E quantos ganhadores/mês?
3. **Fórmula de vouchers**: `+1 por mês em dia` linear, ou com bônus de streak (ex.: 2º mês consecutivo = +2, 3º = +3)?
4. **Handoff Suporte**: qual fila K2Talks existente devo usar (nome exato) ou crio `suporte_d1` nova?
5. **Contrato já em atraso**: se um contrato entrou em atraso e o D-1 do próximo mês chega, disparo mesmo assim ou pulo enquanto houver título vencido em aberto?

Assim que você responder eu já começo pela infra do segundo número + tabelas + a função de sync (etapas 1 e 3), depois a IA e a campanha de sorteio.
