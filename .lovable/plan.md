
# Painel Dispatch Ops — K2 Network

Consolida ~40 jobs `pg_cron` de WhatsApp em uma única tela operacional. Timezone: America/Sao_Paulo. Rota: `/admin/dispatch-ops`.

## Decisões alinhadas
- **Spam:** >1 mensagem em 24h de QUALQUER campanha (mesmo telefone) dispara alerta.
- **Editor de payload:** apenas `admin`.
- **Retenção `campaign_run_log`:** 30 dias (~51k linhas).
- **SLA:** fora do escopo — só métrica realizada.

---

## FASE 1 — MVP (1 dia)

### 1. Schema novo (migração única)

**`campaign_registry`** — catálogo declarativo das ~30 campanhas (semeado por seed).
Campos: `key` (PK, ex: `renovacao-bulk-pilot`), `label`, `grupo` (renovacao/lembrete/k2cob/winback/agenda/atlas), `persona`, `edge_function`, `outreach_table`, `outreach_phone_column`, `outreach_status_column`, `cron_job_name`, `descricao`, `ativo`.

**`campaign_run_log`** — 1 linha por execução real de cron. Preenchida pelo trigger `pg_cron.job_run_details` OU pelas próprias edge functions ao final (preferido).
Campos: `campaign_key` (FK), `run_id`, `started_at`, `finished_at`, `sent`, `failed`, `blocked`, `no_phone`, `pool_size`, `payload_used`, `status` (ok/partial/failed/empty), `error_message`. Índice em `(campaign_key, started_at desc)`. Retenção: cron diário deleta > 30d.

**`campaign_dispatch_config`** (Fase 2, criada já vazia) — override de payload por campanha.

**`campaign_config_audit`** (Fase 2, criada já vazia) — auditoria.

### 2. RPCs security-definer (acesso ao schema `cron`)
- `admin_list_cron_jobs()` → jobname, schedule, active, command (só admin/supervisor).
- `admin_list_cron_runs(_jobname, _limit)` → últimas N execuções de `cron.job_run_details`.
- `admin_dispatch_ops_overview()` → JSON agregado com: campanha, últimas 5 runs, sent_hoje, cadência cron, próxima execução calculada.

Todas checam `has_role(auth.uid(), 'admin')` OR `has_role(auth.uid(), 'supervisor')`.

### 3. Coleta de métricas
Cada campanha tem uma **query padronizada de "sent hoje"** parametrizada por `outreach_table`. Executada por uma RPC `campaign_sent_today(_key)` que roteia por `campaign_registry.outreach_table`.

MVP cobre 10 tabelas: `renovacao_outreach`, `lembrete_vencimento_outreach`, `lembrete_sorte_ultima_chamada_outreach`, `k2cob_outreach`, `k2cob_messages`, `winback_*` (via `client_outreach_log`), `agenda_*` (via `installation_contacts`), `atlas_campaign_events`, `crm_outbound_log`, `whatsapp_outreach`.

### 4. Frontend
Rota `/admin/dispatch-ops` (protegida por `RequireRole admin|supervisor`).

Componentes:
- `DispatchOpsPage.tsx` — layout 3 seções, refresh a cada 30s.
- `DispatchTimeline.tsx` — swimlanes 0h–24h SP. Uma trilha por campanha, marcadores nas execuções (verde/amarelo/vermelho/cinza). Renderizado com SVG + Tailwind (não recharts — mais controle). Tooltip com últimas 3 runs.
- `CampaignCard.tsx` — card por campanha: cadência humana ("a cada 15min, seg–sáb, 09h–16h"), teto teórico, realizados hoje, últimas 5 runs, badges de alerta.
- `AlertBanner.tsx` — topo: contagem de alertas ativos globais.
- Hook `useDispatchOps.ts` — 1 query React Query chamando `admin_dispatch_ops_overview`, refetch 30s.
- `lib/cron.ts` — parser `cron→human PT-BR` + `cron→próximas execuções UTC→SP`.

### 5. Alertas (client-side, MVP)
Calculados no frontend a partir dos dados da RPC (sem persistência):
- **Pool zerado**: últimas 2 runs com `sent=0` e `pool_size=0` → badge amarelo.
- **Gargalo**: últimas 3 runs com `sent/limit < 10%` → badge laranja.
- **Falha**: última run com `status=failed` → badge vermelho.
- **Fora business hours**: run com `started_at` fora da janela cron esperada → badge vermelho.

Fase 2 persiste alertas em tabela + push.

### 6. Sobreposição (spam >1 msg/24h)
RPC `admin_spam_overlap_today()` que faz `UNION ALL` dos outreach das últimas 24h por telefone e retorna quem recebeu ≥2 campanhas distintas. Card dedicado no rodapé com top 20.

---

## FASE 2 (1 semana)

- **Editor de payload**: form no `CampaignCard` (admin) grava em `campaign_dispatch_config`. Edge functions passam a fazer `select payload from campaign_dispatch_config where campaign_key=$1` no início. Migração incremental por campanha.
- **Pausar temporariamente**: RPC `admin_toggle_cron(_jobname, _active)` que faz `cron.alter_job(active := $2)`.
- **Log de mudanças**: trigger em `campaign_dispatch_config` grava em `campaign_config_audit` (quem/quando/de→para).
- **Projeção D+1..D+7**: cron diário 03h SP roda `campaign_projection_refresh` que grava em `campaign_projection` (campaign_key, data, disparos_estimados, pool_estimado, base_zera_em_dias).
- **Views materializadas de pool elegível**: 10 views `v_pool_*` refresh a cada 5min via cron. Alimentam o card "pool agora" real (não só do histórico).
- **Alertas persistidos**: tabela `dispatch_alerts` + notify_admins_push quando novo alerta severidade alta.
- **Guardrails globais**: card com totais WABA/dia, split por persona, split por template.

---

## Detalhes técnicos

**Timezone**: toda conversão UTC↔SP feita no cliente com `Intl.DateTimeFormat('pt-BR', {timeZone:'America/Sao_Paulo'})`. Banco fica em UTC.

**Cron parsing**: biblioteca `cronstrue` (pt-BR) para humanização + `cron-parser` para calcular próximas execuções. `bun add cronstrue cron-parser`.

**Segurança**:
- `campaign_registry` e `campaign_run_log`: `SELECT` para authenticated (só metadados), `ALL` para service_role.
- `campaign_dispatch_config`, `campaign_config_audit`: `SELECT/INSERT/UPDATE` só via RPC, RLS bloqueia acesso direto.
- Todas RPCs sensíveis: `SECURITY DEFINER` + check `has_role`.

**Instrumentação das edge functions (Fase 1.5)**: pequena helper `_shared/run-log.ts` com `logRunStart()` / `logRunEnd()` que grava em `campaign_run_log`. Adicionada nas 4 campanhas críticas primeiro: `renovacao-bulk-pilot`, `renovacao-ai-segunda-chamada`, `lembrete-vencimento-dispatch`, `k2cob-auto-dispatch-all`. Sem isso o painel só vê `cron.job_run_details` (que só diz "rodou/falhou", não quantos envios).

**Fix imediato incluído no MVP**: seed já cria row para `renovacao-bulk-pilot` apontando o problema #1 (mailing 200 MEGAS zerado) como alerta permanente até admin trocar payload via Fase 2. Fase 1 apenas mostra o alerta; a correção real vem com o editor.

---

## Ordem de execução

**Dia 1 (MVP):**
1. Migração: `campaign_registry`, `campaign_run_log`, RPCs, seed das 30 campanhas.
2. Helper `_shared/run-log.ts` + instrumentar 4 edge functions críticas.
3. Frontend: rota + página + 4 componentes + hook + lib/cron.
4. Smoke test: abrir painel, ver timeline com últimas execuções.

**Semana 1 (Fase 2):**
5. `campaign_dispatch_config` + editor + auditoria.
6. Views `v_pool_*` (uma por dia).
7. Projeção D+7 + tabela + card.
8. Alertas persistidos + push.
9. Migrar restantes 26 edge functions para usar `run-log.ts` e ler config de `campaign_dispatch_config`.

---

## Arquivos a criar (MVP)

```
supabase/migrations/2026xxxx_dispatch_ops_mvp.sql
supabase/functions/_shared/run-log.ts
src/pages/DispatchOps.tsx
src/components/dispatch-ops/DispatchTimeline.tsx
src/components/dispatch-ops/CampaignCard.tsx
src/components/dispatch-ops/AlertBanner.tsx
src/components/dispatch-ops/SpamOverlapCard.tsx
src/hooks/useDispatchOps.ts
src/lib/cron.ts
```

Rota registrada em `src/App.tsx` sob `RequireRole`.
