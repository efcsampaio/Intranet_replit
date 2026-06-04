## Aba "Retenção Final" no CRM

Nova aba entre **Winback** e **Configurações**, focada em recuperar clientes que já solicitaram cancelamento e aguardam encerramento. Persona Elis, ofertas agressivas, 4 motivos.

### 1. Banco de dados

Nova tabela `retencao_final_alvo`:
- Identificação: `client_name`, `ixc_client_id`, `ixc_contract_id`, `phone`, `city`
- Motivo: `motivo_categoria` (`inadimplencia` | `mudanca_endereco` | `insatisfacao` | `outros`), `motivo_raw` (texto livre vindo do XLSX)
- Contrato: `plano`, `plano_valor`, `data_ativacao`, `tenure_days`, `valor_em_aberto`
- Pipeline: `status` (`pending_enrichment` | `ready` | `sent` | `responded` | `recuperado` | `perdido` | `cancelled`), `conversation_id`, `sent_at`, `responded_at`, `outcome`, `outcome_note`
- Disparo: `scheduled_send_at`, `last_message_at`, `total_tentativas`
- Auditoria: `import_batch_id`, `imported_by`, `created_at`, `updated_at`

RLS: admin gerencia tudo; admin/cobranca/supervisor leem. GRANTs autenticated.

Trigger `updated_at`. Nova entrada em `outreach_type` enum: `retencao_final`.

### 2. Edge functions

**`retencao-final-import`** — recebe `[{ nome, motivo }]`, classifica `motivo` no enum (heurística por palavras-chave), busca no `clientes_ixc` por nome (fuzzy/trigram) para preencher `ixc_client_id`, `ixc_contract_id`, `phone`, `city`, `plano`, `data_ativacao`. Para títulos em aberto chama `ixc-query`. Cria registros com `status=ready` quando achou contato; `pending_enrichment` quando não.

**`retencao-final-dispatch`** — drena alvos `ready` com `scheduled_send_at <= now()` (ou todos se import marcar imediato). Aplica blacklist (`_shared/blacklist.ts`), valida horário comercial, envia template Cloud API genérico de abertura (`retencao_final_abertura`, 2 variáveis: nome + motivo amigável), abre `whatsapp_conversations`, marca `sent`.

Trigger `pg_cron` a cada 5 min (horário comercial) chamando o dispatch.

**Bot IA — persona Elis "Retenção Final"** em `whatsapp-ai-respond`: detectar quando a conversation é vinculada a um alvo de retenção final (via `retencao_final_alvo.conversation_id`) e injetar `systemPrompt` específico com:
- Persona Elis (consultora de relacionamento K2)
- Importância do cliente, tempo de casa, agradecimento
- Ofertas escalonadas: desconto por insatisfação, aumento de banda, monitoria 30 dias da equipe de qualidade, parcelamento de débitos, perdão parcial de dívida
- Regra mudança de endereço: NÃO insistir em consulta de viabilidade; mencionar de forma sutil que somos o maior provedor da região e que ainda podemos chegar a um acordo
- Tom: humano, empático, agressivo na retenção mas nunca rude
- Encaminhar para humano em sinais de fechamento

### 3. UI

**Aba "Retenção Final"** (entre Winback e Configurações), ícone `LifeBuoy`. Componente `AdminRetencaoFinal`:
- KPI cards: total na fila, enviados hoje, respondidos, recuperados, perdidos
- Botão **"Importar XLSX"** → modal:
  - Drag-drop ou file input
  - Parse client-side com `xlsx` (já provavelmente disponível; checar)
  - Preview das primeiras linhas + mapeamento de colunas
  - Botão "Importar e disparar"
- Tabela paginada (10/pg): nome, motivo (badge colorido por categoria), telefone, status, último contato, ações
- Filtros: motivo, status, busca por nome
- Click numa linha abre `WinbackClientInteractionModal` reutilizado (ou novo modal similar) com histórico de mensagens
- Botão exportar CSV/XLSX da lista filtrada

### 4. Template Meta

Documentar texto sugerido para o cadastro manual no Meta:
- `retencao_final_abertura` (pt_BR): "Olá, {{1}}! Aqui é a Elis, da K2 Network. Vi que você está pensando em encerrar seu plano por {{2}}. Antes disso, posso te oferecer uma última conversa? Tenho certeza que conseguimos um acordo que faça sentido para você."

### Arquivos

```text
supabase/migrations/<ts>_retencao_final.sql
supabase/functions/retencao-final-import/index.ts
supabase/functions/retencao-final-dispatch/index.ts
supabase/functions/whatsapp-ai-respond/persona.ts        (adicionar persona Elis Retenção Final)
supabase/functions/whatsapp-ai-respond/index.ts          (detectar contexto retenção)
src/components/crm/AdminRetencaoFinal.tsx                (UI + import + tabela)
src/components/crm/RetencaoFinalImportDialog.tsx
src/hooks/useRetencaoFinal.ts
src/pages/CRM.tsx                                        (nova aba)
```

### Fora de escopo agora
- Cadastro do template no Meta (manual, instruções no PR)
- Realtime na lista (polling de 30s)
