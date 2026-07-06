## Sprint 8 — Avaliação da Elis

Camada de avaliação sobre as conversas da Elis (whatsapp_conversations), sem novos módulos. Reaproveita fluxo de encerramento comercial no K2Talks e cria um painel de aprendizados dentro do Atlas Copilot.

### 1. Banco (migration única)

Nova tabela `public.elis_evaluations`:
- `conversation_id uuid` (FK whatsapp_conversations, unique)
- `campaign_id uuid` (nullable, FK atlas_campaigns)
- `template_name text`
- `duration_seconds int`
- `message_count int`
- `plano_recomendado text`
- `plano_contratado text`
- `loss_reason text` (check: preco | fidelidade | cobertura | concorrencia | cliente_desistiu | sem_resposta | atendimento_humano | plano_inadequado | outro | null)
- `handoff_realizado bool`
- `resultado_final text` (venda | perda | em_aberto | transferido)
- `classificacao text` (verde | amarelo | vermelho | null)
- `supervisor_id uuid`, `supervisor_note text`, `reviewed_at timestamptz`
- `auto_generated bool`, `created_at/updated_at`

RLS: SELECT/UPDATE apenas admin/gestor_comercial; INSERT via service_role (edge fn). GRANTs padrão.

Function `public.elis_build_evaluation(_conversation_id uuid)` SECURITY DEFINER que:
- Lê whatsapp_conversations + agrega whatsapp_messages (count, min/max created_at).
- Extrai `campaign_id`, `template_name`, `plano_recomendado`, `plano_contratado` do JSONB metadata das mensagens (heurística por chaves conhecidas + fallback null).
- Deriva `resultado_final` a partir de `outcome`/`closing_note`.
- Faz UPSERT em `elis_evaluations` mantendo classificacao/supervisor_* se já existentes.

Trigger `trg_elis_eval_on_close` em `whatsapp_conversations` AFTER UPDATE quando `status` muda para `encerrada` OU `closed_at` é setado → chama `elis_build_evaluation(NEW.id)`.

View `elis_learnings_v` com métricas agregadas dos últimos 30 dias:
- principal motivo de perda, contagem por motivo
- template com melhor taxa de venda
- tempo médio até handoff (min entre primeira msg e handoff)
- taxa de contratação pós-handoff
- total de conversas, vendas, perdas, em aberto

### 2. UI — K2Talks: encerramento comercial

Em `submitCloseComercial` (K2TalksAgentWorkspace.tsx), adicionar no CloseDialog quando `closeKind === "comercial"`:
- Select classificacao (🟢 Excelente / 🟡 Boa / 🔴 Ruim) — opcional, default null
- Select motivo principal (as 9 categorias) — visível somente quando `closeOutcome !== "vencemos"`

Ao confirmar: fazer o UPDATE atual em whatsapp_conversations (trigger auto-cria/atualiza `elis_evaluations`) e em seguida UPSERT em `elis_evaluations` só com os campos preenchidos pelo supervisor (classificacao, loss_reason, supervisor_id, supervisor_note=closeNote, reviewed_at).

### 3. UI — Painel "Aprendizados da Elis"

Novo componente `src/modules/atlas/copilot/components/AprendizadosElisCard.tsx` renderizado no `aside` do CopilotPage, abaixo do AprendizadosCard existente. Lê `elis_learnings_v` via supabase client (SELECT direto — view roda com privilégio do consultante, então dar SELECT a authenticated + policy no view? Views não têm RLS; a view herda das tabelas. Como whatsapp_conversations é admin-only, o painel já fica restrito a admin, coerente com o objetivo).

Exibe bullets:
- Principal motivo de perda (X)
- Objeções/motivos mais comuns (top 3)
- Template com melhor desempenho (nome + taxa)
- Tempo médio até handoff
- Taxa de contratação após handoff
- Total avaliadas / classificação média (contagem 🟢/🟡/🔴)

Estado vazio: "Ainda sem avaliações registradas."

### 4. Fora do escopo

- Não criar página dedicada nem rota nova.
- Não alterar o bot (persona) — apenas o supervisor classifica.
- "Perguntas mais frequentes" fica como TODO no card (requer NLP), exibido só se houver dados no metadata.

### Detalhes técnicos

- Extração de `plano_recomendado`/`plano_contratado`: buscar em `whatsapp_messages.metadata` chaves `plan_recommended`, `plan_contracted`, `plano`. Fallback null.
- `template_name` / `campaign_id`: da primeira mensagem `role='assistant'` com `metadata->>'template_name'` / `metadata->>'campaign_id'`.
- `handoff_realizado`: `EXISTS` mensagem com `metadata->>'handoff'='commercial'` OU `whatsapp_conversations.assigned_to IS NOT NULL` em algum momento (usar flag atual como aproximação).
- Trigger idempotente: UPSERT ON CONFLICT (conversation_id) DO UPDATE mantendo `classificacao`, `loss_reason`, `supervisor_*` se já preenchidos.

### Arquivos

- `supabase/migrations/<ts>_elis_evaluations.sql` (tabela + função + trigger + view + grants + RLS)
- `src/modules/atlas/copilot/components/AprendizadosElisCard.tsx` (novo)
- `src/modules/atlas/copilot/CopilotPage.tsx` (importa card)
- `src/components/k2talks/K2TalksAgentWorkspace.tsx` (extende diálogo comercial + upsert)
- `src/integrations/supabase/types.ts` — regenerado pelo backend após a migration
