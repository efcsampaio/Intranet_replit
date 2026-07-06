# Sprint 6 — Piloto Operacional do Atlas

Habilitar o primeiro envio real controlado via Maestro, com salvaguardas, confirmação explícita e rastreabilidade completa. Nada de novos módulos — apenas um "modo Piloto Controlado" sobre a estrutura de campanha já existente.

## O que será entregue

1. **Modo "Piloto Controlado" na Campanha do Maestro**
   - Nova flag `pilot_mode` na campanha (`draft` continua sendo dry-run).
   - Campanhas criadas via `CampaignCreatorDialog` ganham um passo extra: escolha entre **Simulação** (atual) ou **Piloto Controlado**.
   - Limite máximo de **200 leads** por campanha em modo piloto (bloqueia criação acima disso).

2. **Tela do Piloto** (`/atlas/maestro/piloto/:id`)
   - Cabeçalho com: NAPs selecionadas, quantidade de leads, template escolhido, vendedor responsável.
   - Painel de status: enviados, entregues, falhas, respostas, opt-outs, vendas registradas, receita estimada.
   - Barra de progresso por lote (25 leads).
   - Botão **"Iniciar envio real"** que abre um modal de confirmação exigindo a frase exata:
     _"Confirmo que desejo iniciar envio real via API oficial da Meta."_
   - Sem essa confirmação → permanece em dry-run (usa provider atual).
   - Após início: botões **Pausar**, **Retomar**, **Encerrar**.

3. **Regras automáticas do piloto**
   - Envio em lotes de **25 leads**.
   - Intervalo configurável entre lotes (default 10 min, mínimo 2 min).
   - Auto-pausa se **falha > 15%** (janela dos últimos 50 disparos).
   - Auto-pausa se **opt-out > 3%**.
   - Todo evento (`sent`, `delivered`, `failed`, `read`, `replied`, `opt_out`, `sold`) é gravado em `atlas_campaign_events` e reflete no funil.

4. **Integração com Memória do Atlas**
   - No encerramento do piloto (manual ou automático), grava registro em `atlas_recommendation_history` com: leads enviados, taxa de entrega, taxa de resposta, vendas, receita, tempo total.

## Detalhes técnicos

### Banco (migração única)
- `atlas_campaigns`: adicionar `pilot_mode boolean default false`, `pilot_confirmed_at timestamptz`, `pilot_confirmed_by uuid`, `batch_size int default 25`, `batch_interval_minutes int default 10`, `max_leads int default 200`, `auto_pause_reason text`, `paused_at timestamptz`.
- Trigger de validação: `pilot_mode=true` exige `<= max_leads` leads.

### Edge functions
- **`atlas-maestro-pilot-confirm`**: valida assinatura da frase + user role, marca `pilot_confirmed_at/by`, muda status para `ready`.
- **`atlas-maestro-pilot-dispatch-batch`**: dispara o próximo lote (25). Se `pilot_confirmed_at` for null → dry-run (via `MetaWhatsAppProvider` atual). Se confirmado → envio real via `sendTemplate` (`_shared/whatsapp-cloud.ts`), respeitando blacklist/opt-out/throttle. Calcula taxas e aciona auto-pausa.
- **`atlas-maestro-pilot-tick`**: cron a cada 2 min; para cada campanha `pilot_mode` `running` cujo `last_batch_at + interval` já passou, chama dispatch-batch.
- **`atlas-maestro-pilot-finish`**: encerra + grava `atlas_recommendation_history`.

### UI
- `CampaignCreatorDialog`: novo passo 5 "Modo de execução" com radio Simulação/Piloto + inputs (batch_size, intervalo). Bloqueia > 200 se piloto.
- Nova página `src/modules/atlas/maestro/pilot/PilotControlPage.tsx` com header, KPIs (Enviados/Entregues/Falhas/Respostas/Opt-outs/Vendas/Receita), tabela de leads e histórico de lotes. Realtime via polling 10s.
- Novo componente `PilotConfirmDialog.tsx` (input de frase + checkbox de responsabilidade).
- Rota nova em `App.tsx`: `/atlas/maestro/piloto/:campaignId`.
- Botão "Abrir Piloto" na `CampaignList` para campanhas com `pilot_mode=true`.

### Providers
- Estender `CampaignProvider` (types + K2CampaignProvider): `startPilot`, `pausePilot`, `resumePilot`, `finishPilot`, `getPilotStats(id)`, `dispatchNextBatch(id)`, `confirmRealSend(id, phrase)`.
- Sem quebra de contrato: métodos novos são opcionais.

### Cron
- `atlas-maestro-pilot-tick` a cada 2 minutos via `pg_cron` (usa `net.http_post` como os jobs existentes; migração separada com `supabase--insert`).

## Fora do escopo desta Sprint
- Multi-vendedor com roteamento automático (fica manual, campo `assigned_to`).
- Handoff automático de conversa (respostas ficam apenas registradas).
- Dashboards agregados de múltiplos pilotos (só a tela individual).
- Novos módulos ou insights no Copilot (sem alteração).

## Fluxo do usuário

```text
Radar/NAP -> Criar Campanha -> escolhe "Piloto Controlado" (max 200)
   -> Campanha criada em draft
   -> Abre tela do Piloto
   -> Botão "Iniciar envio real"
   -> Modal exige frase exata + assinatura
   -> Confirmado: status=ready, primeiro lote de 25 dispara
   -> A cada 10min tick chama próximo lote
   -> Se falha>15% ou optout>3% -> pausa automática
   -> Usuário pode Pausar/Retomar/Encerrar
   -> Ao encerrar: grava RecommendationHistory
```
