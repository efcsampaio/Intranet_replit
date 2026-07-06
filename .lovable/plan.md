
# Atlas · Maestro — Orquestrador de Campanhas Comerciais

Módulo novo que transforma as oportunidades geradas pelo Radar Comercial em campanhas rastreáveis. Nesta primeira versão **nenhum disparo real acontece**: todo envio é simulado (dry-run) e todo evento fica registrado para depois plugar a API oficial da Meta que já existe na intranet.

Rota nova: `/atlas/maestro`. Acesso restrito a `edson@k2network.com.br` (mesma regra do Atlas, via `NAP_MONITOR_EMAILS` / guard existente do Atlas).

---

## 1. Backend — schema

Migração única criando todas as tabelas em `public` com GRANTs + RLS (leitura para `authenticated`, escrita via service_role no MVP; policies restritas por `tenant_id` e `created_by`).

**`atlas_campaigns`**
- `id`, `tenant_id`, `name`, `source` (`radar_nap` | `manual` | `import`), `source_nap_id`, `status` (`draft` | `ready` | `running` | `paused` | `finished` | `archived`), `flow_id`, `template_id`, `assigned_to`, `rules` (jsonb), `metrics_cache` (jsonb), `dry_run` (bool default true), `created_by`, `created_at`, `started_at`, `finished_at`, `updated_at`.

**`atlas_campaign_leads`**
- `id`, `campaign_id`, `address_key`, `lead_ref` (jsonb: endereço/score do Radar), `phone`, `whatsapp`, `current_stage` (enum funil), `status` (`pending` | `active` | `won` | `lost` | `opt_out`), `assigned_to`, `last_interaction_at`, `next_action_at`, `attempts`, `fail_reason`, `created_at`, `updated_at`.
- Enum `atlas_funnel_stage`: `selecionado`, `disparo_simulado`, `falha`, `entregue`, `interagiu`, `venceu`, `parou_interagir`, `sem_interacao_48h`, `reimpacto_agendado`, `perdido`, `opt_out`.

**`atlas_campaign_events`**
- `id`, `campaign_id`, `campaign_lead_id`, `event_type` (`created`, `dry_send`, `delivered_sim`, `failed_sim`, `stage_change`, `assigned`, `note`, `webhook_in`), `payload` (jsonb), `created_by`, `created_at`.

**`atlas_flows`**
- `id`, `tenant_id`, `name`, `description`, `status` (`draft` | `active` | `archived`), `created_by`, timestamps.

**`atlas_flow_steps`**
- `id`, `flow_id`, `step_order`, `step_type` (`send_template` | `wait` | `branch` | `assign_human` | `end`), `template_id`, `wait_hours`, `condition` (jsonb), `next_step_id`, timestamps.

**`atlas_wa_templates`** (cache local de templates da Meta — populado manualmente ou por função futura)
- `id`, `tenant_id`, `meta_name`, `language`, `category`, `body_preview`, `variables` (jsonb), `status` (`approved` | `pending` | `disabled`), `raw` (jsonb), timestamps.

Todas as tabelas recebem `GRANT SELECT ON ... TO authenticated`, `GRANT ALL TO service_role`, e trigger `updated_at`.

---

## 2. Edge Functions (todas dry-run)

- **`atlas-maestro-create-campaign`** — recebe `{ nap_prefixo, opportunities[], name, flow_id?, template_id?, assigned_to? }`, cria `campaign` (`status=draft`, `dry_run=true`) e insere `campaign_leads` no stage `selecionado`. Registra evento `created` com o snapshot vindo do Radar.
- **`atlas-maestro-simulate-dispatch`** — recebe `campaign_id`; para cada lead em `selecionado`/`reimpacto_agendado` gera evento `dry_send`, sorteia determinísticamente `entregue`/`falha` (por padrão 100% entregue no MVP), muda stage e agenda `next_action_at = now()+48h`. Atualiza `metrics_cache`.
- **`atlas-maestro-tick`** (cron 15min, respeitando guardrails IXC — apenas leitura de tabelas Atlas) — varre `campaign_leads` com `next_action_at <= now()`: aplica regras (48h sem interação → `sem_interacao_48h` + `reimpacto_agendado`; parou de interagir → agenda Template B; venceu → encerra e emite evento `won`). Nunca envia de verdade.
- **`atlas-maestro-webhook-sim`** — endpoint para simular eventos da Meta (`delivered`, `read`, `reply`, `failed`, `opt_out`) contra um lead específico. Serve para QA e para o dev poder testar o funil sem tocar na Meta.
- **`atlas-maestro-templates-sync`** — stub que lê `atlas_wa_templates` (não chama Meta ainda). Deixa contrato pronto para plugar `GRAPH_API` no futuro.

Nenhuma delas chama `whatsapp-cloud` / Evolution. `MetaWhatsAppProvider` no frontend também inicia com `dryRun=true`.

---

## 3. Providers (frontend)

Novo namespace `src/modules/atlas/maestro/providers/`:

- `types.ts` — interfaces `CampaignProvider`, `CampaignEventProvider`, `FlowProvider`, `TemplateProvider`, `WhatsAppProvider` (com `dryRun`, `send(templateId, to, vars)`, `subscribeEvents()`).
- `k2/K2CampaignProvider.ts` — Supabase real (tabelas acima).
- `k2/K2FlowProvider.ts`, `k2/K2TemplateProvider.ts`, `k2/K2CampaignEventProvider.ts`.
- `meta/MetaWhatsAppProvider.ts` — implementação com `dryRun=true` fixo; método `send` retorna `{ ok: true, simulated: true }` e registra evento via `CampaignEventProvider`.
- `mock/MockCampaignProvider.ts` — dados sintéticos para dev sem Cloud.
- `MaestroProvidersContext.tsx` — bundle análogo ao `RadarProvidersContext`.

---

## 4. Serviços (regras puras, testáveis)

`src/modules/atlas/maestro/services/`:

- `FunnelStageMachine.ts` — transições permitidas + guardas.
- `CampaignRulesEngine.ts` — aplica JSON de regras (falha temporária vs. inválida, 48h, reimpacto, encerrar quando venceu).
- `CampaignMetricsCalculator.ts` — deriva KPIs (`entregues`, `interações`, `taxa_entrega`, `taxa_interação`, `taxa_conversão`).
- `LeadFeedbackToRadar.ts` — quando lead vira `venceu`, marca `address_key` para retroalimentar o score do Radar (grava em `atlas_nap_score.componentes` numa próxima iteração; MVP só emite evento).

Nenhum service importa Supabase — recebe providers via context.

---

## 5. UI — `/atlas/maestro`

`src/modules/atlas/maestro/MaestroPage.tsx` com shell no mesmo padrão do Radar (fundo `#040c20`, header com badge Beta, `TenantProvider` + `MaestroProvidersProvider`).

Componentes em `src/modules/atlas/maestro/components/`:

1. **`MaestroDashboard`** — cards agregados (campanhas ativas, leads em curso, taxa média de entrega/interação/conversão simuladas).
2. **`CampaignList`** — tabela com status, origem (`radar_nap` mostra prefixo), template, funil resumido, ações (abrir, pausar, arquivar).
3. **`CampaignFunnel`** — funil visual por stage com contagens + drill-down (lista de leads no stage).
4. **`CampaignCreatorDialog`** — wizard 4 passos:
   - Passo 1: origem (fila NAP vinda do Radar / import manual).
   - Passo 2: seleção de leads (checkbox all/some).
   - Passo 3: template + fluxo + vendedor.
   - Passo 4: revisão + "Criar em modo simulação".
5. **`TemplatePicker`** — lista `atlas_wa_templates`, mostra preview de variáveis.
6. **`FlowBuilder`** — editor simples (lista ordenada de steps + form por step). Sem drag-and-drop no MVP.
7. **`LeadTimeline`** — timeline de `atlas_campaign_events` de um lead.
8. **`MaestroTechPanel`** — igual ao `AtlasTechPanel`: mostra estado do dry-run, últimas execuções do `tick`, contagem de eventos, erros.

Guardas de rota: novo `AtlasMaestroGuard` reaproveita a checagem por e-mail já usada no Atlas.

Sidebar/nav: adicionar item "Atlas · Maestro" abaixo de "Radar Comercial" apenas para e-mails autorizados.

---

## 6. Integração com o Radar Comercial

No `NapDetailPanel` / `OccupancyQueue`:

- Adicionar botão **"Criar campanha"** acima da fila.
- Modo de seleção: checkbox por lead + "selecionar todos".
- Ao confirmar, abre `CampaignCreatorDialog` já pré-preenchido (`source=radar_nap`, `source_nap_id=prefixo`, leads = seleção).
- Após criar, toast com link "Abrir no Maestro" → `/atlas/maestro?campaign=<id>`.

Nenhuma outra tela do Radar muda.

---

## 7. Ordem de entrega

1. Migração (tabelas + enum + grants + RLS + triggers).
2. Edge functions dry-run (`create-campaign`, `simulate-dispatch`, `tick`, `webhook-sim`, `templates-sync` stub) + cron do `tick`.
3. Providers + services + `MaestroProvidersContext`.
4. UI Maestro (dashboard, list, funil, wizard, template picker, flow builder simples, timeline, tech panel) + guard/route/nav.
5. Botão "Criar campanha" na fila do Radar → wizard pré-preenchido.

---

## Fora deste escopo (próximas iterações)

- Disparo real via Meta Cloud (hoje já existe no CRM, mas Maestro fica dry-run).
- Flow builder visual drag-and-drop.
- Retroalimentação automática do score do Radar quando lead vira `venceu` (fica só como evento).
- Atribuição por múltiplos vendedores / roteamento por carteira.
- Import CSV de leads fora do Radar.

## Confirmações

- OK criar tudo já em `dry_run=true` sem qualquer botão que force envio real nesta versão?
- OK restringir acesso ao Maestro somente ao Edson agora (mesmo padrão do Atlas)?
- Confirma o enum de stages exatamente como listado (11 estados)?
