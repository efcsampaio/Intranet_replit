## Objetivo

Puxar leads/oportunidades do **Kommo** (WhatsApp, Facebook, Instagram — todos os pipelines) para a intranet e deixar a **Elis** conduzir o cliente até o fechamento. Kommo continua sendo a fonte de captação; a intranet vira o "cockpit" de atendimento. Quando a venda estiver pronta, ocorre handoff para humano coletar documentos e efetivar.

Direção do sync: **Kommo → Intranet** (espelho, sem escrita de volta nessa fase).

## Como vai funcionar (visão do usuário)

1. Lead cai no Kommo (WhatsApp/FB/IG) do jeito que já cai hoje.
2. A cada X minutos, a intranet busca leads novos/atualizados no Kommo.
3. Cada lead vira uma **oportunidade Kommo** na intranet, com:
   - Dados do lead (nome, telefone, canal de origem, pipeline, status Kommo, tags, valor).
   - Últimas mensagens do lead (para a Elis ter contexto).
4. A Elis:
   - Classifica intenção e prioridade.
   - Reengaja dentro da janela de 24h da Meta (mensagem de aquecimento).
   - Reagenda tentativas futuras em caso de insucesso (usa o calendário de dispatch já existente).
   - Quando detecta intenção de fechar → cria **handoff humano** (atendente comercial finaliza no WhatsApp e coleta docs).
5. Toda a operação de Elis fica visível numa nova aba **"Kommo"** dentro do módulo Atlas/CRM.

## Como vai funcionar (visão técnica)

### 1) Autenticação Kommo
- Token de "Integração privada" já criado pelo usuário no Kommo.
- Guardar como secret: `KOMMO_ACCESS_TOKEN` + `KOMMO_SUBDOMAIN` (`k2network`).
- Base URL: `https://k2network.kommo.com/api/v4`.

### 2) Tabelas novas (Cloud/Supabase)
- `kommo_leads` — espelho 1:1 do lead do Kommo (id_kommo, pipeline_id, status_id, responsible_user_id, price, tags, created_at_kommo, updated_at_kommo, raw JSONB, sync_at).
- `kommo_contacts` — contatos vinculados (nome, telefone, email, id_kommo).
- `kommo_messages` — últimas mensagens da conversa (para contexto da Elis).
- `kommo_sync_runs` — log de cada polling (janela, novos, atualizados, erros).
- `kommo_opportunities` — camada de negócio consumida pela UI/Elis:
  - `status_elis` (novo → aquecendo → qualificado → pronto_para_venda → handoff → perdido → reabordar).
  - `intent_score`, `next_action_at`, `handoff_owner_id`, `reason_lost`, `notes`.
  - FK para `kommo_leads.id_kommo`.

Todas com RLS + GRANT padrão (`authenticated` + `service_role`).

### 3) Edge functions
- `kommo-poll-leads` (cron a cada 5 min): consulta `GET /leads?filter[updated_at][from]=<last_sync>&with=contacts` no Kommo, faz upsert em `kommo_leads`/`kommo_contacts`, cria linha em `kommo_opportunities` para leads novos.
- `kommo-poll-messages` (cron a cada 5 min): puxa `GET /chats/conversations` das oportunidades ativas para alimentar a Elis com histórico recente.
- `kommo-reconcile` (cron 1×/dia madrugada): full-scan das últimas 72h para garantir que nada foi perdido (respeita `mem://ops/ixc-load-guardrails` — janela madrugada).
- `elis-kommo-tick` (cron a cada 10 min): pega oportunidades com `next_action_at <= now()` e:
   - Classifica via Lovable AI (gemini-2.5-flash).
   - Gera próxima ação (mensagem de aquecimento, reagendamento, handoff).
   - Envia WhatsApp via Meta Cloud (número do CRM que já usamos hoje).
   - Registra evento em `atlas_timeline_events`.
   - Respeita `crm_blacklist` (`_shared/blacklist.ts`).
- `elis-kommo-handoff`: cria notificação para o comercial (grupo WhatsApp via Evolution, conforme memória "Alertas internos") quando lead chega em `pronto_para_venda`.

### 4) UI — nova aba "Kommo" no Atlas/CRM
- Página `src/pages/AtlasKommo.tsx` (ou nova aba dentro de `CRM.tsx`).
- **KPIs:** leads novos hoje, aquecendo, qualificados, prontos p/ venda, perdidos, taxa de handoff.
- **Kanban** por `status_elis` (arrastar não escreve no Kommo — só atualiza `kommo_opportunities`).
- **Modal do lead:** dados Kommo + timeline de mensagens + ações rápidas (forçar aquecimento, marcar handoff, reabordar em X dias).
- **Filtro por pipeline/canal** (WhatsApp/FB/IG).

### 5) Regras de negócio importantes
- **Sem escrita no Kommo** nessa fase — atendentes que ainda usam o Kommo não são afetados.
- **Janela 24h Meta**: se última mensagem do cliente foi há >23h, Elis dispara template aprovado antes de mensagem livre.
- **Reagendamento em insucesso**: aplica cooldown de 3/7/14 dias progressivo (parametrizável).
- **Handoff**: cria linha em `atlas_actions` + notifica grupo comercial via Evolution.
- **Não fazer polling agressivo**: 5 min é o mínimo; jobs pesados só na madrugada (respeitando `ixc-load-guardrails`).

## Fora do escopo desta primeira fase

- Escrita de volta no Kommo (mudar status, adicionar nota lá) — pode entrar em fase 2 se quiser reduzir dependência da ferramenta.
- Webhook do Kommo em tempo real — polling atende bem no início.
- Migração completa (aposentar o Kommo) — só depois de validar Elis em produção.

## Perguntas que preciso confirmar antes de codar

1. **Cadência do polling**: 5 min OK, ou prefere 2 min / 10 min?
2. **Canal de resposta da Elis**: usar o **mesmo número WhatsApp do CRM/Elis atual** (Meta Cloud), certo? Ou tem um número novo para leads Kommo?
3. **Handoff**: quando pronto p/ venda, notificar **qual grupo** (comercial geral? por canal? por vendedor responsável no Kommo)?
4. **Pipelines Kommo**: filtro algum pipeline específico (ex: só "Vendas Novas") ou puxa tudo mesmo?
