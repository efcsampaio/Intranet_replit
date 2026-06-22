## Objetivo

Na aba **CRM → Renovação**:
1. Adicionar cards de KPI de disparos (total, sucesso, falha) acima da tabela de clientes.
2. Falhas ficam separadas para enriquecimento futuro (telefone inválido, opt-out, etc).
3. Quando o cliente clicar nos botões da campanha, a IA encerra e a conversa vai para a fila **Renovação** no K2Talks (persona **Cecilia**).
4. Botão "Agora não" reagenda nova tentativa para **60 dias** depois.

---

## 1. Banco de dados

### Nova tabela `renovacao_outreach` (log de disparos)
Cada envio do template gera 1 linha. É a fonte dos KPIs e da fila de enriquecimento.

Colunas principais:
- `renovacao_id` (fk → contratos_renovacao)
- `ixc_contrato_id`, `ixc_cliente_id`, `phone`, `persona` (Cecilia)
- `template_name` (renovacao_presente_mega_v1)
- `status`: `sent` | `delivered` | `read` | `replied` | `failed`
- `failure_reason` (texto livre — `no_phone`, `invalid_phone`, `blacklist`, `optout`, `meta_error:131026`, etc.)
- `failure_category` (enum p/ agrupar enriquecimento: `phone_missing`, `phone_invalid`, `blocked`, `meta_error`, `other`)
- `button_clicked` (`presente` | `atendente` | `agora_nao` | null)
- `meta_message_id`, `sent_at`, `replied_at`, `attempt` (1 ou 2)
- RLS: leitura para admin/cobranca/comercial/supervisor; insert/update só service_role.

### Alterações em `contratos_renovacao`
- `proxima_tentativa_at` (timestamptz) — preenchido quando cliente clica em "Agora não" (now + 60 dias).
- Novo valor no enum `renovacao_status_negociacao`: `aguardando_novo_contato`.

### Atualização da fila K2Talks
- `UPDATE k2talks_queues SET persona_name = 'Cecilia' WHERE key = 'renovacao'`.
- Criar persona `Cecilia` em `k2talks_personas` (tom acolhedor, foco renovação) e vincular `persona_id`.

---

## 2. Edge functions

### `renovacao-send-whatsapp` (modificar)
- Persistir 1 linha em `renovacao_outreach` em **todo** caminho:
  - sucesso → `status=sent`, `meta_message_id`
  - blacklist/optout/no_phone/meta_error → `status=failed` + `failure_category` apropriada
- Continua atualizando `status_negociacao=em_negociacao` no sucesso.

### `whatsapp-webhook` (modificar)
Adicionar tratamento quando a mensagem recebida vier de um telefone com `renovacao_outreach` recente (últimos 30 dias, status sent/delivered/read):
- Botão **"Quero meu presente"** ou **"Falar com atendente"** →
  - Marca outreach `status=replied`, `button_clicked=presente|atendente`
  - Marca `contratos_renovacao.status_negociacao=em_negociacao`
  - Cria/atualiza conversa no K2Talks fila `renovacao` (persona Cecilia) via mesma rotina já usada em outras filas; encerra IA (`ai_paused=true` na conversa)
- Botão **"Agora não"** →
  - `button_clicked=agora_nao`
  - `contratos_renovacao.proxima_tentativa_at = now() + interval '60 days'`
  - `status_negociacao=aguardando_novo_contato`
  - Resposta automática curta agradecendo
- Resposta em texto livre (não-botão): também roteia para fila Renovação (sem encerrar tentativa).

---

## 3. Frontend (`AdminRenovacaoContratos.tsx`)

Novo hook `useRenovacaoOutreachKpis()` lendo `renovacao_outreach`:
- `total_disparos`, `sucesso` (sent+delivered+read+replied), `falha` (failed), `cliques_presente`, `cliques_atendente`, `cliques_agora_nao`, `aguardando_60d`.

Acima da `<Card>` da tabela, 4 cards compactos:

```text
┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐
│ Disparos     │ │ Sucesso      │ │ Falha        │ │ Reagendados  │
│ 1.234        │ │ 1.180 (95%)  │ │ 54           │ │ 87           │
│ últimos 30d  │ │ entregues    │ │ Enriquecer → │ │ +60d         │
└──────────────┘ └──────────────┘ └──────────────┘ └──────────────┘
```

- Card "Falha" é clicável → abre modal/sheet listando os contratos que falharam agrupados por `failure_category`, com botão "Enriquecer telefone" (já existe `enrichRenovacaoPhone`).
- Atualiza junto com refetch após sync/envio.

Trocar `defaultMessage` em `AdminRenovacaoContratos.tsx`: assinar como **Cecilia** em vez de Elis (linha 91).

---

## 4. Sequência de implementação

1. Migration: tabela `renovacao_outreach`, coluna `proxima_tentativa_at`, novo valor de enum, persona Cecilia, update da fila.
2. Atualizar `renovacao-send-whatsapp` com persistência no log.
3. Adicionar handler de botões no `whatsapp-webhook`.
4. Frontend: hook de KPIs + 4 cards + modal de falhas + trocar Elis→Cecilia na mensagem padrão.
5. Deploy das edge functions.

---

## Detalhes técnicos

- **Janela de correlação webhook→outreach**: lookup por `phone` em `renovacao_outreach` últimos 30d, status ∈ (sent, delivered, read). Pega a mais recente.
- **Reagendamento**: apenas grava `proxima_tentativa_at`; o cron `renovacao-sync-contratos` (ou um novo job futuro) pode disparar a 2ª onda. Por ora não criamos o job — a coluna fica pronta.
- **Persona Cecilia** vive em `k2talks_personas` (separada de Elis); o front do K2Talks já lê `persona_name` da fila, então o avatar/tom seguem automaticamente.
- **Roteamento ao K2Talks**: reaproveita o padrão das filas existentes (`whatsapp_conversations` + `queue_key='renovacao'`), sem inventar tabela nova.
