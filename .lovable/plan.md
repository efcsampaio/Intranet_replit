
# Rotina de antecipação de instalações

Objetivo: todo dia às 19h (seg-sáb), se houver vaga em D+1, convidar clientes agendados de D+2 a D+14 a antecipar. Processar respostas dos botões do template `agenda_antecipacao`, sinalizar visualmente os "pendentes" na Agenda e refletir confirmações/recusas.

## 1. Banco de dados

### Novas colunas em `installation_contacts`
- `anticipation_status` text — `null | 'invited' | 'wants_anticipate' | 'declined' | 'anticipated'`
- `anticipation_invited_at` timestamptz
- `anticipation_responded_at` timestamptz
- `anticipation_target_date` date — D+1 oferecido na última invitação
- `anticipation_original_scheduled_at` timestamptz — guarda data original p/ detectar quando IXC sync moveu para D+1
- `confirmed_keep_original` boolean default false — cliente disse "manter agendamento" (também pula reforço da véspera)

### Nova tabela `anticipation_runs` (log diário)
- `id uuid pk`, `run_date date`, `target_date date`, `weekday int`, `capacity int`, `occupied int`, `vacancies int`, `invited int`, `accepted int`, `declined int`, `created_at`

RLS: admin/noc leitura; service-role escreve.

## 2. Edge function `agenda-antecipacao-run`

Disparada por pg_cron às 19h BRT (22:00 UTC), seg-sáb. Aceita override `{ target_date?: 'YYYY-MM-DD' }` p/ teste manual.

Fluxo:
1. Calcula D+1 BRT. Se domingo → encerra com log "domingo, sem instalações".
2. `capacity = weekday===6 ? 25 : 31`.
3. Conta `installation_contacts` em D+1 (`scheduled_at` no range BRT, status_ixc não cancelado). 
4. Se `occupied >= capacity` → grava run com `invited=0` e encerra.
5. `vacancies = capacity - occupied`. Busca candidatos em D+2..D+14:
   - status_ixc ativo, não cancelado
   - `anticipation_status` ∈ {null, 'invited' (>72h atrás)}  — evita reconvite no dia seguinte
   - `confirmed_keep_original = false`
   - phone preenchido
   - ordena por `scheduled_at` ASC, limita a `vacancies`
6. Para cada candidato envia template `agenda_antecipacao` via WhatsApp Cloud API com `{{1}}=nome curto`, `{{2}}=data atual formatada (DD/MM período)`, `{{3}}=amanhã formatado`.
7. Atualiza candidato: `anticipation_status='invited'`, `anticipation_invited_at=now()`, `anticipation_target_date=D+1`, `anticipation_original_scheduled_at=scheduled_at`.
8. Grava `anticipation_runs`.

Reusa helpers de `supabase/functions/_shared/whatsapp-cloud.ts` e padrão do `agenda-instalacoes-auto-dispatch`.

## 3. Cron schedule (pg_cron)

```sql
select cron.schedule(
  'agenda-antecipacao-19h',
  '0 22 * * 1-6',  -- 22:00 UTC = 19:00 BRT, seg a sáb
  $$ select net.http_post(
       url:='https://qzzhdsrerqvbgrenptyo.supabase.co/functions/v1/agenda-antecipacao-run',
       headers:='{"Content-Type":"application/json","apikey":"<ANON>"}'::jsonb,
       body:='{}'::jsonb
     ); $$
);
```

## 4. Webhook `whatsapp-webhook` — tratar respostas

Extender o handler atual para reconhecer payloads dos quick-reply do template `agenda_antecipacao`:

- Botão "Quero antecipar" (payload `ANTECIPAR_SIM` ou texto correspondente):
  - Marca `anticipation_status='wants_anticipate'`, `anticipation_responded_at=now()`.
  - Envia `crm_master_notifications` com `kind='antecipacao_solicitada'` (já existe rota de notificação master) → time comercial recebe alerta `[AGENDA – ANTECIPAÇÃO]` com nome, data atual, nova data D+1.
  - Bot responde texto curto: "Show! Já avisei o time, em instantes te chamamos pra confirmar a antecipação. 💙"

- Botão "Não, manter agendamento" (`ANTECIPAR_NAO`):
  - `anticipation_status='declined'`, `anticipation_responded_at=now()`, `confirmed_keep_original=true`, `status_contato='confirmado'`.
  - Bot responde com data + período atuais: "Combinado! Mantemos sua instalação para *DD/MM* no período da *manhã/tarde*. Até lá! 💙"

`confirmed_keep_original=true` faz a função `agenda-instalacoes-auto-dispatch` (modo default e reforço) pular o cliente — adicionar filtro `eq('confirmed_keep_original', false)`.

## 5. Sync IXC detecta antecipação efetivada

Em `agenda-instalacoes-sync`, após upsert: se um registro com `anticipation_status='wants_anticipate'` agora tem `scheduled_at` na mesma data de `anticipation_target_date`, marcar `anticipation_status='anticipated'`. Isso remove o "piscando" da UI.

## 6. UI — sinalização "pendente antecipação"

Em `src/pages/AgendaInstalacoes.tsx` (e/ou cards/lista relevante), adicionar:
- Badge animado (`animate-pulse`, cor accent/warning) na linha quando `anticipation_status='invited'` ou `'wants_anticipate'`, com tooltip "Convidado a antecipar para DD/MM" / "Cliente quer antecipar — comercial precisa atualizar IXC".
- Tokens semânticos do design system (sem cores hardcoded).

Hook `useAgendaInstalacoes` já carrega esses campos automaticamente após regenerar `types.ts` pós-migration.

## 7. Logs / observabilidade

- Cada run grava em `anticipation_runs` (vagas, convidados, aceites, recusas — agregado nightly).
- Logs estruturados nos `console.log` da edge: `[antecipacao] target=YYYY-MM-DD capacity=X occupied=Y invited=Z`.

## Ordem de execução

1. Migration: colunas + tabela `anticipation_runs` + RLS.
2. Edge function `agenda-antecipacao-run`.
3. Patch em `whatsapp-webhook` p/ botões.
4. Patch em `agenda-instalacoes-sync` p/ marcar `anticipated`.
5. Patch em `agenda-instalacoes-auto-dispatch` p/ pular `confirmed_keep_original`.
6. UI: badge "piscando" na Agenda.
7. Cron via `supabase--insert` (contém URL/anon do projeto).

## Pendências que preciso de você ANTES de codar

- **Nome exato do template** na Meta (ex.: `agenda_antecipacao`?) e idioma (`pt_BR`).
- **Payloads dos 2 quick-reply buttons** configurados no template (string que a Meta devolve no webhook). Sem isso eu uso heurística de texto ("antecipar"/"manter") como fallback, mas o ideal é o payload exato.
