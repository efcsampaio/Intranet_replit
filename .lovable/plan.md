## Handoff Atlas (Elis) → K2Talks fila Comercial

Reaproveita 100% a infra existente: a fila `comercial` do K2Talks já usa `whatsapp_conversations` + `whatsapp_messages`, e o `whatsapp-ai-respond` já implementa `handoff_commercial` (roteia a conversa marcando `queue_key='comercial'` + `human_handoff=true`). Só falta ligar isso ao Atlas.

### 1. Schema — `atlas_opportunities`
Adicionar (migration):
- `status` novos valores permitidos: `QUALIFICADO_PARA_HANDOFF`, `EM_ATENDIMENTO_K2TALKS`, `CLIENTE`, `PERDIDO_K2TALKS`
- Colunas novas:
  - `handoff_conversation_id uuid` (FK → whatsapp_conversations)
  - `handoff_briefing text`
  - `handoff_summary text`
  - `handoff_intent text`
  - `handoff_suggested_plan text`
  - `handoff_assigned_to uuid`
  - `closed_by_agent uuid`
  - `closed_note text`

`converted_at` e `handoff_at` já existem.

### 2. Tool nova no Elis Atlas — `handoff_atlas_comercial`
No `whatsapp-ai-respond/index.ts`:
- Registrar tool `handoff_atlas_comercial` (args: `suggested_plan`, `intent`, `interest_level`, `summary`).
- Só é exposta quando `isAtlasPilotConversation === true`. Persona Elis Atlas passa a ter APENAS essa tool de handoff (não `handoff_commercial`/`financeiro`/`retencao`).
- Executor `executeHandoffAtlas`:
  1. Chama `routeConversationToComercialQueue` (já existente) — marca a conversa como `queue_key='comercial'`, `human_handoff=true`, `assigned_to=null`. Assim ela aparece automaticamente no workspace K2Talks → Comercial.
  2. Atualiza `atlas_opportunities`: `status='QUALIFICADO_PARA_HANDOFF'`, `handoff_at=now()`, `handoff_conversation_id`, `handoff_briefing`, `handoff_summary`, `handoff_intent`, `handoff_suggested_plan`.
  3. Grava `atlas_timeline_events { event_type='handoff_qualificado', payload:{...} }`.
  4. Notifica master (`notify-master`) com resumo — igual ao winback já faz.
  5. Envia mensagem-briefing como `role='system'` no `whatsapp_messages` para o agente ver o resumo direto no K2Talks quando abrir a conversa.
- Safeguard: se a IA prometer "vou transferir" sem chamar a tool, dispara `handoff_atlas_comercial` automaticamente (adaptar bloco existente).

### 3. Callback quando agente K2Talks fecha
K2Talks já tem UI de fechamento que atualiza `whatsapp_conversations` (`outcome`, `closed_at`, `closed_by`, `closing_note`). Em vez de criar webhook externo, criar trigger DB:

- Trigger `AFTER UPDATE ON whatsapp_conversations` — quando `outcome` transita de NULL → valor E `queue_key='comercial'` E existe `atlas_opportunities.handoff_conversation_id = NEW.id`:
  - `outcome IN ('fechou','venda','convertido')` → `status='CLIENTE'`, `converted_at=now()`
  - `outcome IN ('perdeu','desistiu','sem_interesse')` → `status='PERDIDO_K2TALKS'`
  - Demais → `status='EM_ATENDIMENTO_K2TALKS'`
  - Copia `closed_by`/`closing_note` para atlas.

Também trigger em `assigned_to`: quando um agente assume (`assigned_to` passa a não-nulo), setar `status='EM_ATENDIMENTO_K2TALKS'` e `handoff_assigned_to`.

### 4. UI — `/atlas/piloto`
- Timeline mostra nova coluna badge de status com cores para os 4 status novos.
- Card "Ver conversa" já leva ao K2Talks (usa `queue_key='comercial'`).
- Novo KPI: "Handoffs qualificados" e "Convertidos".
- No modal de detalhes do lead qualificado: mostrar `handoff_summary` + `handoff_suggested_plan` + link "Abrir no K2Talks".

### 5. Não vamos criar
- Endpoint `POST /k2talks/api/contacts` externo — não é necessário; K2Talks é interno e lê `whatsapp_conversations`.
- Webhook externo de callback — trigger DB é mais confiável.

### Arquivos afetados
- Migration nova (schema + trigger).
- `supabase/functions/whatsapp-ai-respond/index.ts` (tool + executor + persona Atlas).
- `src/pages/AtlasPiloto.tsx` (KPIs, status, modal).
- (Opcional) documentação curta em `.lovable/plan.md`.

### Fora de escopo
- Fluxo de "assumir atendimento" no K2Talks — já existe.
- Ranking/gamificação do agente — próxima iteração.

Confirma que sigo?