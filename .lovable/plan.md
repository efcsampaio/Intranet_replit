
# Integração completa da fila Renovação no K2Talks Atendimento

## Objetivo

Permitir que admin/supervisor/comercial/cobranca selecionem a fila **Renovação** dentro do `K2TalksAgentWorkspace` (aba *Atendimento*) e atendam os clientes pelo mesmo fluxo unificado já usado por K2Cob, Retenção Final, Comercial e Agenda — claim, transferência, envio de texto/áudio/anexo, realtime, KPIs, etc.

## Decisão de modelagem

Hoje, Renovação não tem um modelo próprio de "conversa": o disparo só grava em `renovacao_outreach` e o cliente, ao responder, cai no fluxo geral do `whatsapp-webhook`, que cria/atualiza uma `whatsapp_conversations` com `queue_key='renovacao'`. Isso é exatamente o mesmo padrão das filas **Comercial** e **Agenda** dentro do K2Talks.

**Decisão:** padronizar Renovação sobre `whatsapp_conversations` + `whatsapp_messages` (já suportado pelo workspace via RPC `k2talks_list_whatsapp_conversations`). Não criar nova tabela.

Como `k2talks_queues.conversations_table` hoje aponta para `contratos_renovacao` (usado pelo `K2TalksQueueDetail` em `/k2talks/renovacao` para listar contratos a renovar), vamos:

- Trocar `conversations_table` da fila `renovacao` para `whatsapp_conversations` (alinha com o workspace).
- Manter a tela `/k2talks/renovacao` (QueueDetail) funcionando para a visão de contratos: ela passa a usar o mesmo path do Comercial/Agenda para listar conversas; a visão de contratos a renovar continua disponível em `CRM → Renovação`.

## Mudanças

### 1. Migration: realinhar a fila renovacao

```sql
update public.k2talks_queues
   set conversations_table = 'whatsapp_conversations',
       messages_table = 'whatsapp_messages'
 where key = 'renovacao';
```

Sem mudança em `allowed_roles` (já contém admin/comercial/cobranca/supervisor).

### 2. Webhook: garantir `queue_key='renovacao'`

Em `supabase/functions/whatsapp-webhook/index.ts`, no handler de botão do template de Renovação que já existe, garantir que, ao criar/atualizar a `whatsapp_conversations` correspondente ao telefone do `renovacao_outreach`, o registro receba `queue_key='renovacao'` e `human_handoff=true` para "Quero meu presente" / "Falar com atendente". Para "Agora não", manter o auto-reagendamento e não criar conversa de atendimento.

### 3. Disparo: anexar `queue_key` ao criar conversa

Em `supabase/functions/renovacao-send-whatsapp/index.ts`, após o `messages` da Meta API responder com sucesso, fazer `upsert` em `whatsapp_conversations` por `phone` setando `queue_key='renovacao'` (se não existir) — isso permite que a conversa apareça na fila mesmo antes do cliente responder, com `status='aguardando'` e `assigned_to=null`. Também gravar o telefone normalizado igual ao webhook (com 55).

### 4. Frontend: nada a mexer no workspace

`K2TalksAgentWorkspace` já trata qualquer fila com `conversations_table='whatsapp_conversations'` via `k2talks_list_whatsapp_conversations` e `whatsapp_messages`. Trocando a coluna na fila, a Renovação aparece automaticamente:

- no dropdown de filas (aba *Atendimento*)
- no card da aba *Filas* (já aparece hoje)
- no detalhe `/k2talks/renovacao` — mesma UX de Comercial/Agenda (lista de conversas + modal)

### 5. KPIs de "em fila" em `/k2talks` (Filas tab)

Em `src/pages/K2Talks.tsx` o branch que conta "em fila" para `conversations_table='contratos_renovacao'` deixa de ser usado. O branch `else` (whatsapp_conversations) já cobre — confirmar que o else final faz `count` filtrando `queue_key=q.key`. Se não fizer, adicionar.

### 6. CRM → Renovação (visão de contratos)

Continua intacta — `AdminRenovacaoContratos` lê `contratos_renovacao` direto, sem depender de `k2talks_queues.conversations_table`.

## Resumo técnico

```text
ANTES:
  k2talks_queues.renovacao.conversations_table = 'contratos_renovacao'
  → supportedQueue(q) === false  (workspace ignora)
  → fila some do dropdown de Atendimento

DEPOIS:
  k2talks_queues.renovacao.conversations_table = 'whatsapp_conversations'
  → supportedQueue(q) === true
  → fila aparece p/ todos com allowed_roles atendido
  → conversas vêm de whatsapp_conversations WHERE queue_key='renovacao'
  → mensagens vêm de whatsapp_messages
  → envio reusa o pipeline whatsapp já existente
```

## Arquivos afetados

- Migration nova: `supabase/migrations/<timestamp>_renovacao_use_whatsapp_conversations.sql`
- `supabase/functions/renovacao-send-whatsapp/index.ts` — upsert em `whatsapp_conversations`
- `supabase/functions/whatsapp-webhook/index.ts` — garantir `queue_key='renovacao'` no handoff
- `src/pages/K2Talks.tsx` — remover o branch específico de `contratos_renovacao` no contador "em fila"
