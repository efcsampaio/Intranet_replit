# Sprint 3 · Atlas Copilot

Novo módulo que passa a ser a **home do Projeto Atlas**. Nesta Sprint **não** implementamos IA — só a infraestrutura (schema, providers, services, UI) que permitirá plugar IA depois. Todo Insight nesta versão vem de **regras determinísticas** rodando sobre dados já existentes (Radar, Maestro, NAPs, campanhas).

Rota: `/atlas/copilot`. Acesso: mesma regra do Atlas (Edson por enquanto). Redirect: `/atlas` → `/atlas/copilot`, e o item de menu "Atlas" passa a apontar para o Copilot; Radar Comercial e Maestro viram sub-itens.

---

## 1. Backend — schema

Migração única, seguindo o padrão do projeto (GRANTs + RLS + trigger updated_at).

**Enums**
- `atlas_insight_category`: `comercial`, `campanhas`, `financeiro`, `infraestrutura`, `expansao`, `churn`, `operacional`, `executivo`.
- `atlas_insight_priority`: `critica`, `alta`, `media`, `baixa`.
- `atlas_insight_status`: `novo`, `visto`, `em_andamento`, `concluido`, `ignorado`, `expirado`.
- `atlas_insight_impact`: `receita_alta`, `receita_media`, `reducao_churn`, `economia_operacional`, `baixo`.
- `atlas_insight_source`: `rule_engine`, `ai` (reservado), `manual`.
- `atlas_action_status`: `pendente`, `em_andamento`, `concluida`, `descartada`.

**`atlas_insights`**
`id`, `tenant_id`, `categoria`, `prioridade`, `status`, `titulo`, `descricao`, `impacto`, `confianca` (int 0-100), `modulo` (`radar`|`maestro`|`financeiro`|...), `origem` (`atlas_insight_source`), `rule_key` (dedupe), `entity_ref` (jsonb: `{ type, id, label }`), `acao_recomendada` (jsonb: `[{label, kind, target}]`), `payload` (jsonb), `expires_at`, `dismissed_by`, `dismissed_at`, `created_at`, `updated_at`. Unique parcial `(tenant_id, rule_key)` onde `status not in ('concluido','ignorado','expirado')` para não duplicar.

**`atlas_actions`** (Action Center)
`id`, `tenant_id`, `insight_id` (nullable), `titulo`, `descricao`, `prioridade`, `modulo`, `assigned_to` (uuid), `due_at`, `status`, `result_metric` (jsonb: `{ tipo, valor, unidade }`), `executed_at`, `executed_by`, `created_at`, `updated_at`.

**`atlas_timeline_events`**
`id`, `tenant_id`, `event_type` (`campaign_created`, `leads_found`, `nap_score_changed`, `campaign_efficiency_drop`, `insight_generated`, `action_executed`, ...), `titulo`, `descricao`, `entity_ref` (jsonb), `modulo`, `severity` (`info`|`warn`|`success`), `payload` (jsonb), `created_at`. Índice por `(tenant_id, created_at desc)`.

**`atlas_copilot_runs`** (telemetria do rule engine)
`id`, `tenant_id`, `run_type` (`insights` | `timeline`), `started_at`, `finished_at`, `insights_generated`, `insights_updated`, `errors` (jsonb), `duration_ms`.

RLS: leitura para `authenticated` com `tenant_id` do usuário (segue o padrão do Atlas), escrita via `service_role`. GRANTs explícitos para `authenticated` (SELECT + UPDATE limitado a `status`/`dismissed_*` em `atlas_insights` e `atlas_actions`) e `ALL` para `service_role`.

---

## 2. Edge Functions

Todas em `supabase/functions/`, CORS via `npm:@supabase/supabase-js@2/cors`, dry-run friendly.

- **`atlas-copilot-generate-insights`** — orquestra o `InsightEngine`: roda todas as regras cadastradas, faz upsert por `rule_key`, marca como `expirado` o que não foi mais gerado. Registra em `atlas_copilot_runs`. Regras iniciais (leem tabelas existentes, sem tocar em IXC direto):
  1. **NAP com alto potencial** — `atlas_nap_score` top N por score + `nap_ocupacao.livres > 0`.
  2. **Campanha perdeu eficiência** — `atlas_campaigns.metrics_cache` com queda de taxa de interação semana vs. semana.
  3. **Região com potencial de expansão** — bairros com muitas oportunidades Data Stone sem cobertura (`atlas_campaign_leads` fora de NAP).
  4. **Clientes em risco de churn** — usa `churn_campaigns` / `k2cob_contratos_alvo` já existentes (só leitura agregada).
  5. **Fila do Radar parada** — NAPs com score alto e nenhuma campanha criada há > 14 dias.
- **`atlas-copilot-timeline-collector`** — pooling de eventos recentes (campanhas criadas, leads Data Stone importados, score recalculado, insights novos) e materializa em `atlas_timeline_events`.
- **`atlas-copilot-search`** — busca estruturada sobre NAPs / campanhas / bairros (SQL parametrizado, whitelist de intents). Sem LLM. Retorna resultado + insight relacionado.
- **`atlas-copilot-action-execute`** — recebe `action_id`, aplica side-effect determinístico (ex.: abrir campanha no Maestro devolve URL, marcar action como `concluida`, gerar `atlas_timeline_events` de `action_executed`). Nada que dispare WhatsApp real.

Cron: `generate-insights` e `timeline-collector` a cada 15 min (respeitando guardrails IXC — só leem tabelas Atlas/campanhas).

---

## 3. Providers (frontend)

`src/modules/atlas/copilot/providers/`:

- `types.ts` — `CopilotProvider`, `InsightProvider`, `RecommendationProvider`, `ActionProvider`, `TimelineProvider`, `CopilotSearchProvider`.
- `k2/K2InsightProvider.ts`, `K2ActionProvider.ts`, `K2TimelineProvider.ts`, `K2CopilotSearchProvider.ts` — Supabase real.
- `mock/MockInsightProvider.ts`, `MockActionProvider.ts`, `MockTimelineProvider.ts` — dados sintéticos para dev.
- `CopilotProvidersContext.tsx` — mesmo padrão de `RadarProvidersContext` / `MaestroProvidersContext`.

Providers não sabem de UI e a UI não sabe de Supabase.

---

## 4. Serviços (regras puras, testáveis)

`src/modules/atlas/copilot/services/`:

- `PriorityCalculator.ts` — combina impacto + confiança + recência → prioridade.
- `ConfidenceCalculator.ts` — score 0-100 a partir de sinais (tamanho amostra, recência, ocupação, delta métrica).
- `ImpactCalculator.ts` — mapeia categoria + payload → enum `atlas_insight_impact`.
- `InsightEngine.ts` — registry de regras (`InsightRule[]`), roda contra providers, emite candidatos.
- `RecommendationEngine.ts` — dado um Insight, gera lista de `acao_recomendada` (deep links para `/atlas/radar-comercial?nap=...`, `/atlas/maestro?campaign=...`, etc.).
- `ActionGenerator.ts` — materializa Insights de alta prioridade como linhas em `atlas_actions`.
- Regras individuais em `services/rules/*.ts` (uma por arquivo) — cada regra recebe providers via injeção, sem Supabase direto.

Cobertura de testes leve: `PriorityCalculator`, `ConfidenceCalculator`, uma regra sample (`NapHighPotentialRule`).

---

## 5. UI — `/atlas/copilot`

Shell no mesmo padrão do Radar/Maestro (fundo `#040c20`, `TenantProvider` + `CopilotProvidersProvider`, header com badge Beta).

Componentes em `src/modules/atlas/copilot/components/`:

1. **`CopilotGreeting`** — "Bom dia/Boa tarde, {nome}." + resumo do dia (contagens por prioridade). Saudação varia por hora local (SP).
2. **`InsightSummaryStrip`** — 4 chips (Críticos / Altos / Médios / Baixos) clicáveis (filtram a lista).
3. **`InsightFeed`** — lista de `InsightCard` ordenada por prioridade + confiança + criado. Sem tabela.
4. **`InsightCard`** — título, descrição, badges (categoria, impacto, confiança %), botões de ação (Visualizar NAP, Criar campanha, Ignorar, Marcar como concluído). Ações chamam `ActionProvider.execute`.
5. **`ActionCenter`** — lista compacta agrupada por prioridade, cada linha com botão "Executar" que abre o módulo alvo (`/atlas/maestro?campaign=...`, `/atlas/radar-comercial?nap=...`) e marca a action como `em_andamento`.
6. **`CopilotTimeline`** — coluna direita, eventos recentes formatados como "HH:mm — Título".
7. **`CopilotSearchBar`** — input global; chama `atlas-copilot-search`; devolve cards de resultado + insight relacionado.
8. **`CopilotTechPanel`** — igual ao `AtlasTechPanel`: última execução do engine, contagem por categoria, regras ativas, erros.

Layout: coluna principal (Greeting → SummaryStrip → SearchBar → InsightFeed → ActionCenter) + coluna lateral (Timeline + TechPanel). Responsivo: colunas empilham no mobile.

Sem gráficos tradicionais. Cada Insight tem CTA claro.

Guard: reaproveita `AtlasGuard` (mesma checagem por e-mail). Sidebar: grupo "Atlas" com sub-itens Copilot (novo, marcado padrão), Radar Comercial, Maestro. `/atlas` redireciona para `/atlas/copilot`.

---

## 6. Integrações leves com módulos existentes

- **Radar Comercial**: passa a emitir `atlas_timeline_events` quando uma NAP tem score recalculado e quando uma fila é criada; nenhuma mudança de UI.
- **Maestro**: emite `campaign_created` / `campaign_efficiency_drop` na tabela de timeline; o `metrics_cache` já existente alimenta a regra de queda de eficiência.
- **Radar Financeiro / Churn**: só leitura das tabelas já existentes; nenhuma mudança nelas.

Nenhum módulo existente muda de comportamento — só ganha "hooks" de escrita idempotentes na timeline.

---

## 7. Ordem de entrega

1. Migração (enums + 4 tabelas + grants + RLS + triggers + índices).
2. Edge functions (`generate-insights`, `timeline-collector`, `search`, `action-execute`) + cron.
3. Providers + services + regras iniciais + `CopilotProvidersContext`.
4. UI Copilot (greeting, summary strip, feed, action center, timeline, search bar, tech panel) + guard/rota/nav + redirect `/atlas`.
5. Hooks de timeline em Radar/Maestro.

---

## Fora deste escopo

- IA (LLM/embeddings) — só a fenda: `origem='ai'` e providers plugáveis.
- Notificações push do Copilot.
- Copilot móvel dedicado.
- Ranking de vendedores / gamificação.
- Ações que disparem WhatsApp real.

## Confirmações

- OK o Copilot virar **home do Atlas** (`/atlas` → `/atlas/copilot`) e Radar/Maestro descerem no menu?
- OK manter acesso restrito ao Edson nesta primeira versão (mesma regra do Atlas)?
- OK as 5 regras iniciais listadas (NAP potencial, queda de campanha, expansão, churn, fila parada) — quer alguma a mais/menos?
