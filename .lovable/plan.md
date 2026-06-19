## Contexto atual (importante)

Hoje a "Isabela" do K2Cob só existe como **nome em mensagens scriptadas** (templates, botões de PIX, antecipação, etc.). Quando um cliente da fila K2Cob manda uma mensagem livre (ex.: 2 dias depois do template de bloqueado, sem clicar em botão), a mensagem cai no `whatsapp-ai-respond` e é respondida pela **Cecília VerificaNet** (persona errada para cobrança/financeiro). Não existe uma persona LLM "Isabela" hoje.

Este plano cria essa persona, dá contexto histórico a ela, e aplica a mesma regra de redirecionamento de suporte que já existe nas outras filas.

## O que vou construir

### 1. Detecção da persona Isabela (K2Cob)
No `whatsapp-ai-respond/index.ts`, antes de escolher a persona, verifica se o telefone tem:
- conversa aberta em `k2cob_conversations` (status ≠ `encerrada`) **ou**
- registro recente em `k2cob_contratos_alvo` (cliente da carteira de cobrança) **ou**
- outreach recente em `k2cob_outreach` (últimos 14 dias)

Se sim → persona = **ISABELA** (prioridade acima de Cecília/Elis/Retenção Final, exceto se já houver `retencao_final` em curso).

### 2. Persona Isabela (novo bloco em `persona.ts`)
- Identidade: Isabela, assistente de cobrança/financeiro da K2 Network.
- Tom: empático, direto, sem moralizar atraso, foco em facilitar pagamento.
- Capacidades: explicar valor/vencimento, gerar 2ª via PIX (já tem fluxo scriptado — IA orienta o cliente a digitar "PIX" ou similar para acionar), confirmar pagamento, oferecer "desbloqueio de confiança".
- **NUNCA** se confunde com Cecília/Elis e não oferece planos comerciais nem win-back.

### 3. Contexto histórico injetado no systemPrompt da Isabela
Bloco `buildIsabelaContext()` em `persona.ts` que recebe:
- **Dados do alvo** (de `k2cob_contratos_alvo`): nome, contrato, status internet (CA/A), valor PIX, vencimento, status PIX, observações.
- **Outreach recente** (de `k2cob_outreach`, últimos 14 dias): templates disparados, datas, status de entrega. Ex.: "há 2 dias enviamos template `cobranca_bloqueado` — cliente está respondendo a esse contato".
- **Atendimentos anteriores** (de `k2cob_conversations` + `k2cob_messages`): resumo das últimas N conversas encerradas (data, motivo de encerramento, snippet final), para a IA entender que esse cliente já foi atendido antes e não tratar como contato novo.
- **Pagamentos/eventos** (de `k2cob_conversation_events` / `k2cob_payment_checks`): se já houve quitação, promessa de pagamento etc.

Tudo determinístico (consultas, sem alucinação) e formatado em texto compacto.

### 4. Regra global de redirecionamento de suporte
Mesma regra já adicionada às outras personas — incluída no systemPrompt da Isabela:
- Se cliente pedir suporte técnico, chamado, mudança de plano/endereço, cancelamento, etc. → responder educadamente com link `https://wa.me/5508005912660` e encerrar.
- **Exceção:** segunda via / acordo / pagamento / desbloqueio → Isabela RESOLVE (é o core dela), não redireciona.

### 5. Handoff humano da Isabela
- Mantém a tool `handoff_humano` existente, mas instruída a usar **apenas** para casos financeiros complexos (Serasa, contestação de valor, parcelamento fora da régua). Encaminha para K2Cob (fila do operador).
- Não usar handoff para suporte técnico (cai na regra do redirecionamento).

## Detalhes técnicos

**Arquivos alterados:**
- `supabase/functions/whatsapp-ai-respond/persona.ts` — exporta `buildIsabelaContext(...)` + `ISABELA_BASE_PROMPT`.
- `supabase/functions/whatsapp-ai-respond/index.ts`:
  - nova flag `isK2CobConversation` antes de escolher persona;
  - busca paralela: alvo, outreach 14d, últimas 3 conversas encerradas, eventos;
  - `activeBasePrompt` passa a considerar Isabela;
  - `personaLabel` nos logs/notify atualizado.
- (Opcional) migration: índice em `k2cob_outreach(phone, sent_at desc)` se ainda não houver, para a query de histórico ser barata.

**Sem mudança de UI.** Tudo no edge function.

## O que preciso confirmar antes de implementar

1. **Escopo do "atendimentos anteriores"**: trago resumo das últimas **3 conversas encerradas** dos últimos **90 dias**, ou prefere outro recorte?
2. **Handoff humano da Isabela**: quando ela precisar de humano (ex.: cliente contesta dívida), encaminho para a **fila K2Cob → Meus Atendimentos** do operador online (mesma lógica de hoje da Cecília Retenção Final), correto?
3. **Cliente fora da base K2Cob mas que mandou mensagem**: se o telefone NÃO está em `k2cob_contratos_alvo` nem teve outreach, NÃO ativo Isabela (mantém Cecília atual). OK?
