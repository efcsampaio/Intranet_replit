
# Calendário de Disparos — Plano

Nova aba dentro de `/admin/dispatch-ops` que centraliza o planejamento mensal de todas as campanhas de disparo em massa (Renov_IA 1ª/2ª chamada, Lembrete D1 vencimento, K2Cob D+1..D+7, Sorte em Dia Última Chamada, Retenção Final, Winback). É a fonte única de verdade que os edge functions de disparo passam a consultar antes de disparar.

## Como vai funcionar (visão de negócio)

1. **Visão calendário**: grid mensal (estilo Google Calendar) com um "bloco" por campanha agendada no dia, mostrando nome + teto de disparos (ex: "Renov_IA — 1200 disparos").
2. **Editar cronograma**: admin pode arrastar bloco entre dias, mudar teto, pausar dia, criar novo agendamento. Regras de janela horária (ex: só 08h-18h SP) continuam nas edge functions.
3. **Modal do dia**: ao clicar num dia com disparos, abre modal com, por campanha:
   - Fila prevista (quantos leads devem entrar hoje)
   - Disparados / Falhas / Entregues
   - Respondidos (interagiram)
   - **Finalizado com sucesso** (renovou / pagou / assinou — extraído do próprio status da fila da campanha, sem consultar IXC de novo)
   - **Reagendados de dias anteriores** ("clientes de 2ª chamada — 1º disparo em 08/07, sem interação, mailling 400MB PLUS")
4. **Motor de reagendamento**: job diário (03h SP) varre leads das campanhas que não finalizaram, aplica a regra por campanha (ex: Renov_IA sem interação → +7 dias no mailling 2ª chamada) e cria/atualiza a entrada no calendário do dia futuro. Aparece como bloco "recorrente" com badge "reagendado".

## Regra de "finalizado com sucesso" (só usa dados que já temos)

| Campanha | Tabela fonte | Coluna/critério de sucesso |
|---|---|---|
| Renov_IA | `renovacao_outreach` + `contratos_renovacao` | contrato renovado (status já rastreado pelo bot) |
| K2Cob D+1..D+7 | `k2cob_conversations` + `k2cob_payment_checks` | pagamento confirmado (fluxo Isabela → pediu PIX → pago) |
| Lembrete D1 vencimento | `lembrete_vencimento_outreach` | flag de pagamento já registrada pela rotina |
| Sorte em Dia Última Chamada | `lembrete_sorte_ultima_chamada_outreach` | flag de conversão da própria fila |
| Retenção Final | `retencao_final_alvo` | status "retido" já existente |
| Winback | `churn_campaigns` | status "recuperado" já existente |

Se algum critério não estiver 1:1 numa coluna existente, adiciono `success_at timestamptz` na tabela de outreach correspondente e preencho a partir do webhook/flow já existente — sem chamar IXC novamente.

## Tabelas novas (Lovable Cloud)

```
dispatch_calendar_schedule
  id, campaign_key (text), scheduled_date (date), cap (int),
  window_start (time), window_end (time),
  status ('planned'|'running'|'done'|'paused'|'skipped'),
  auto_generated (bool), source_schedule_id (uuid null),  -- se veio de reagendamento
  notes (text), created_by, created_at, updated_at

dispatch_calendar_reschedule_rules
  campaign_key (text pk), trigger ('sem_interacao'|'interagiu_sem_conversao'|'falha_temp'),
  offset_days (int), max_retries (int), target_mailling (text),
  active (bool), updated_at

dispatch_calendar_lead_carryover
  id, campaign_key, lead_ref (jsonb), from_date, to_date,
  reason, created_at   -- popula o modal "2ª chamada"
```

RLS: SELECT para `authenticated`; INSERT/UPDATE/DELETE só via `has_role(auth.uid(),'admin')`. GRANT completos + `service_role` para as edge functions.

## Edge functions novas

- `dispatch-calendar-rollover` (cron diário 03h SP): aplica regras de reagendamento por campanha → grava `dispatch_calendar_lead_carryover` + garante bloco no `dispatch_calendar_schedule` do dia alvo.
- `dispatch-calendar-day-report` (chamada pelo modal): agrega on-the-fly disparados/falhas/sucesso/carryover a partir das tabelas de outreach existentes.

As edge functions de disparo (`renovacao-ia-dispatch`, `k2cob-auto-dispatch`, `lembrete-*`) passam a ler `cap` e `status` do dia em `dispatch_calendar_schedule` antes de rodar — se `paused` ou `done`, pulam.

## Frontend

- `src/pages/DispatchOps.tsx`: adicionar `<Tabs>` com abas "Visão geral" (atual) e "Calendário de disparos".
- `src/components/dispatch-ops/calendar/`:
  - `CalendarMonthView.tsx` (grid 7×5, drag-and-drop com `@dnd-kit/core` — já instalado se não estiver adiciono)
  - `ScheduleBlock.tsx`
  - `DayDetailModal.tsx` (métricas + lista de carryover)
  - `RescheduleRulesDrawer.tsx` (config das regras por campanha)
- Hooks: `useDispatchCalendar(month)`, `useDayReport(date)`.

## Entregas por etapa

Como o escopo é grande, entrego em duas etapas dentro dessa aprovação:

**Etapa 1 (esta iteração)**: schema, RLS, seed das campanhas atuais no calendário do mês corrente, aba nova com visão mensal read+edit, modal do dia com métricas (usando dados existentes), regras de reagendamento configuráveis por campanha.

**Etapa 2 (próxima mensagem sua)**: cron `dispatch-calendar-rollover` + integração real do `cap` nas edge functions de disparo (troca a cota hardcoded pela do calendário). Faço em separado porque toca em 6+ edge functions críticas de produção e prefiro ligar uma por vez com você acompanhando.

## Fora do escopo
- Nada de reescrever lógica de negócio das campanhas.
- Não mexo em IXC, Meta Cloud, nem nas tabelas `*_outreach` existentes (só leio, e adiciono `success_at` se faltar).
- Não crio nova UI de disparo — só planejamento.

Aprova pra eu começar pela Etapa 1?
