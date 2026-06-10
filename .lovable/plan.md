## K2Talks — Hub unificado de WhatsApp na intranet

Objetivo: transformar o workspace do K2Cob em uma **plataforma multi-fila** (K2Talks), onde cada módulo (K2Cob, Retenção Final, Comercial, Renovação, Agenda, …) tem sua própria fila, mas todos compartilham o mesmo shell de atendimento, presença de agentes, motor de mensagens (Meta Cloud API) e regras de compliance (blacklist, opt-out, throttle).

### Sobre o impacto nas filas que já rodam

**Não há impacto operacional se seguirmos a abordagem incremental abaixo.** A estratégia é:

- **Não renomeamos tabelas existentes** (`k2cob_conversations`, `k2cob_messages`, `k2cob_agent_presence`, `k2cob_outreach`, `retencao_final_alvo`, etc). Elas continuam funcionando exatamente como hoje.
- Criamos uma camada nova `k2talks_*` que **referencia** as filas existentes via um identificador de fila (`queue_key`). As filas atuais (`k2cob` e `retencao_final`) são registradas como linhas na nova tabela `k2talks_queues`, mantendo seu backend próprio.
- O refactor de UI é puramente visual/organizacional: o componente `K2CobAgentWorkspace` vira `K2TalksWorkspace` recebendo `queue_key` como prop. A rota `/k2cob` continua existindo e renderiza o workspace com `queue_key="k2cob"` — comportamento idêntico.
- Webhooks Meta, bot IA, presença, envio de mensagem, polling de PIX: **nenhuma alteração de assinatura**. Continuam apontando para os mesmos endpoints.

Filas novas (Comercial, Renovação, Agenda) entram em tabelas próprias (`comercial_conversations`, `renovacao_conversations`, …) seguindo o **mesmo formato** das tabelas K2Cob, e o workspace as lê de forma genérica via um adapter por fila.

---

### Arquitetura

```text
┌──────────────────────── K2Talks (UI shell único) ─────────────────────────┐
│                                                                            │
│  Sidebar de filas   │   Lista de conversas      │   Chat + perfil          │
│  ─────────────────  │  ──────────────────────   │  ─────────────────────   │
│  • K2Cob            │  (renderizada via         │  (mesmo painel, mesma    │
│  • Retenção Final   │   adapter da fila ativa)  │   composição de         │
│  • Comercial        │                           │   mensagens, mesma       │
│  • Renovação        │                           │   presença)              │
│  • Agenda           │                           │                          │
└────────────────────────────────────────────────────────────────────────────┘
            │                       │                        │
            ▼                       ▼                        ▼
   k2talks_queues          adapter por fila          Meta Cloud API
   (config + persona)      (k2cob, retencao,         (token/numero único
                            comercial, …)             — sem mudança)
```

### Estrutura de tabelas (nova camada — não substitui as existentes)

```sql
-- Catálogo central de filas
create table public.k2talks_queues (
  key            text primary key,        -- 'k2cob' | 'retencao_final' | 'comercial' | ...
  name           text not null,
  description    text,
  persona_name   text not null,           -- 'Isabela', 'Elis', ...
  persona_role   text,                    -- 'cobranca', 'retencao', ...
  allowed_roles  text[] not null,         -- roles que podem operar a fila
  conversations_table text not null,      -- ex: 'k2cob_conversations'
  messages_table      text not null,      -- ex: 'k2cob_messages'
  send_function       text not null,      -- ex: 'k2cob-send-message'
  active         boolean not null default true,
  created_at     timestamptz default now()
);
```

Sementes iniciais: `k2cob` (reaproveita tabelas atuais), `retencao_final` (idem). Novas filas vão sendo adicionadas conforme criadas.

### Componentes a criar / renomear (fase frontend)

- `src/components/k2talks/K2TalksLayout.tsx` — shell com sidebar de filas
- `src/components/k2talks/K2TalksQueueSidebar.tsx`
- `src/components/k2talks/K2TalksWorkspace.tsx` — genérico, recebe `queueKey`
- `src/components/k2talks/adapters/` — um adapter por fila expondo: `useConversations`, `useMessages(convId)`, `sendMessage(...)`, permissões. K2Cob e Retenção Final viram adapters finos sobre os hooks já existentes (`useK2CobConversations`, `useRetencaoFinal`).
- Rota nova `/k2talks` (default na primeira fila permitida ao usuário).
- Rota antiga `/k2cob` continua, agora redirecionando para `/k2talks/k2cob` (sem regredir UX).

### Edge functions

- **Mantemos** `k2cob-send-message`, `k2cob-webhook`, `whatsapp-ai-respond`, etc — sem refactor agora.
- Para cada fila nova: criamos `<fila>-send-message` reaproveitando o helper compartilhado `_shared/whatsapp-cloud.ts` e a blacklist (`_shared/blacklist.ts`). Padrão idêntico ao K2Cob.
- Compliance global (em resposta ao alerta da Meta): centralizamos em `_shared/outbound-guard.ts` três regras aplicadas por TODA função outbound:
  1. `crm_blacklist` (já obrigatório no projeto)
  2. opt-out: se o telefone tem `optout_at`, bloqueia
  3. throttle por número: máximo N envios/hora por destinatário
  Isso protege K2Cob e Retenção Final que já rodam — apenas adicionamos a checagem, sem mudar interface.

### Roadmap incremental (entrega por fases, cada fase é deployável e reversível)

**Fase 0 — Compliance shared (zero risco para filas atuais)**
- Criar `_shared/outbound-guard.ts` e `crm_optout` (tabela).
- Aplicar guard em `k2cob-send-message`, `whatsapp-outreach`, `retencao-*` envios existentes.

**Fase 1 — Catálogo de filas + rota K2Talks (sem mexer no K2Cob atual)**
- Migration `k2talks_queues` + seeds (`k2cob`, `retencao_final`).
- Nova rota `/k2talks` renderizando o shell, com adapters K2Cob e Retenção Final.
- `/k2cob` redireciona para `/k2talks/k2cob`. Funcionalidade idêntica.

**Fase 2 — Fila Renovação (primeira fila nova de verdade)**
- Tabelas `renovacao_conversations`, `renovacao_messages` (mesmo schema do K2Cob).
- Edge function `renovacao-send-message` + entrada no webhook Meta para rotear mensagens da renovação à fila certa (chave: telefone + contexto/template).
- Adapter `renovacao` no K2Talks. Persona definida com você antes de codar.

**Fase 3 — Filas Comercial e Agenda**
- Mesmo padrão da Fase 2.
- Roteamento de inbound: o webhook Meta consulta `k2talks_queues` + última conversa ativa do telefone para decidir destino (evita "mensagem caiu na fila errada").

**Fase 4 — Dashboard de saúde Meta**
- Quality rating, taxa de bloqueio, taxa de resposta, throttle hit — por fila.

### Roteamento de inbound (ponto crítico — explicado)

Hoje toda mensagem que chega no número Meta cai no K2Cob (porque é o único consumidor). Quando passar a ter múltiplas filas, o webhook precisa decidir o destino. Regra:

1. Se o telefone tem **conversa ativa** em alguma fila (status != encerrada) nos últimos 7 dias → mantém naquela fila.
2. Senão, se chegou via **resposta a um template** específico → fila do template.
3. Senão → fila default configurada em `k2talks_queues` (provavelmente K2Cob).

Isso preserva 100% do comportamento atual enquanto não houver outras filas ativas (sempre cai na regra 3 → K2Cob).

### O que NÃO entra agora

- Unificar `k2cob_messages` + `retencao_messages` em uma única tabela `k2talks_messages` (custoso e arriscado; fica para V2 depois das filas estabilizadas).
- Personas dinâmicas por fila no bot IA — primeiro estabilizamos roteamento e UI.
- Transferência de conversa entre filas (V2).

### Resumo do impacto

| Área | Impacto agora |
|---|---|
| K2Cob em produção | Nenhum (rota mantida, tabelas mantidas, funções mantidas) |
| Retenção Final | Nenhum (vira adapter; backend igual) |
| Webhook Meta | Nenhum até Fase 2; depois ganha roteador com fallback default = K2Cob |
| Bot IA / PIX / Cobrança | Nenhum |
| Compliance Meta (alerta de spam) | Melhora imediata na Fase 0 (opt-out + throttle aplicados a tudo) |

Se aprovar, começo pela **Fase 0** (que já endereça o alerta da Meta) e na sequência a **Fase 1** (catálogo + shell K2Talks com K2Cob e Retenção Final como adapters).
