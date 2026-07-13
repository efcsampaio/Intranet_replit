## Objetivo

Rodar hoje (13/07) 2 novos pilotos Atlas com **leads inéditos** (respeitando cooldown 60d Data Stone / blacklist / sem outreach 30d):

- **Piloto Alvarenga — Raio 800m NAP 1096** · 150 leads
- **Piloto Jardim Silvina — 8 NAPs** · 150 leads

Fluxo idêntico ao anterior:
`Elis aborda → apresenta oferta → cliente escolhe plano + data de vencimento → handoff automático para fila **Comercial** (persona humana coleta dados/documentos).`

## Fila de handoff

Fila `comercial` (K2Talks · Comercial, allowed_roles: admin, comercial). O roteamento já é automático quando `atlas-elis-nudge-tick` detecta intent `escolheu_plano` ou `pediu_atendente` na conversa (mesmo fluxo do piloto anterior). **Sem mudanças de código nessa parte.**

## Passos de execução

### 1. Alvarenga (150 leads novos, NAP 1096, raio 800m)

1. Rodar `atlas-nap-opportunities` para NAP 1096 (raio 800m) e filtrar `status='NOVO'` sem `campaign_id`.
2. Filtros server-side já aplicados pela função:
   - Blacklist (`crm_blacklist`)
   - Sem outreach nos últimos 30 dias
   - Telefone válido (10-13 dígitos)
   - Dedup por address_key
   - Cooldown Data Stone 60d
3. Ordenar por `score` desc, cortar em 150.
4. Criar campanha via `atlas-maestro-create-campaign`:
   - `name: "Piloto Alvarenga 800m 2026-07-13"`
   - `source: "radar_nap"`, `source_nap_id: 1096`
   - `template_id: 08ea5bda-...` (`e_desperta_curiosidade` — mesmo do piloto 07/07)
   - `pilot_mode: true`, `max_leads: 150`, `batch_size: 25`, `batch_interval_minutes: 10`
5. Confirmar via `atlas-maestro-pilot-confirm` → cron `atlas-maestro-pilot-tick` dispara em batches de 25 a cada 10 min (~1h para completar).

### 2. Jardim Silvina (150 leads novos, 8 NAPs)

Já existe função dedicada `atlas-piloto-jardim-silvina-prepare` que distribui em 5 buckets × 5 templates. Ajuste mínimo:

1. Chamar `atlas-piloto-jardim-silvina-prepare` com `{ max_leads: 150, exclude_previous_campaigns: true }`.
   - **Ajuste na função:** aumentar constante `MAX_LEADS` de 100 → 150 e adicionar cláusula `NOT IN (SELECT DISTINCT address_key FROM atlas_campaign_leads WHERE campaign_id IN (<pilotos anteriores JS>))` para garantir leads inéditos.
   - Distribuição: 30 leads por bucket × 5 templates.
2. Rodar `atlas-piloto-jardim-silvina-fire` para agendar disparo hoje às 09h30 SP (ou "agora" se rodado após 09h30).

### 3. Guardrails

- **Auto-pause a 15% de falha** já ativo em `atlas-maestro-pilot-tick` (mesmo guardrail que pausou Kommo). Mantém.
- Monitoramento em `/atlas/campanhas` (cards de progresso) + `atlas-pilot-report` para métricas hora-a-hora.
- **Handoff para Comercial:** `atlas-elis-nudge-tick` detecta intent → cria conversa em `whatsapp_conversations` com `queue_key='comercial'`, aparece na fila em tempo real.

## Riscos / observações

- **Kommo Reengaje segue pausado** — não faz parte deste disparo (falha de 29% precisa análise separada antes de retomar).
- 300 mensagens Meta reais serão enviadas (custo template marketing).
- Alvarenga 07/07 e Jardim Silvina 09/07 tiveram status `finished` — leads antigos ficam excluídos pelo dedup `address_key` + `atlas_campaign_leads` histórico.
- Se `atlas-nap-opportunities` retornar < 150 leads novos para Alvarenga (raio 800m já explorado no 07/07), aviso e uso o que houver + sugiro ampliar raio para 1200m.

## Detalhes técnicos

Arquivos alterados:
- `supabase/functions/atlas-piloto-jardim-silvina-prepare/index.ts` — parametrizar `MAX_LEADS` e excluir address_keys já usados.

Funções chamadas (sem alteração):
- `atlas-nap-opportunities`, `atlas-maestro-create-campaign`, `atlas-maestro-pilot-confirm`, `atlas-piloto-jardim-silvina-fire`.

Após aprovação, executo os 2 disparos em sequência e reporto contagens reais (leads elegíveis encontrados / enfileirados / primeiro batch enviado).
