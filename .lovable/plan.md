# Detecção rápida + handoff automático Renov_IA → Renovação

## Objetivo

Reduzir o tempo entre o cliente assinar o contrato no portal e o atendente confirmar a troca de plano, sem sobrecarregar o banco nem o IXC.

## Fluxo final

```text
Cecília envia link → cliente assina no portal
   ↓ (cron 5/5 min, só candidatos com inbound recente)
renovacao-check-renewals detecta data_renovacao_ixc atualizada
   ↓
1. marca contrato como 'renovado'
2. push para admins (já existe)
3. NOVO: conversa migra de queue_key 'renov_ia' → 'renovacao'
4. NOVO: bot pausa (human_handoff = true) e cria nota "Cliente assinou, alterar plano no IXC (contrato X, plano atual Y)"
   ↓
Atendente verifica IXC, altera plano e digita comando no chat:
   /plano-ok    (ou clica botão "Plano alterado")
   ↓
NOVO edge function 'renovacao-ai-finalizar':
- Cecília envia ao cliente: "✅ Plano atualizado! A nova velocidade já está disponível. Qualquer coisa, é só chamar. Obrigada!"
- fecha conversa (status='closed', outcome='renovado_sucesso', closed_at=now)
```

## Mudanças

### 1. Cron mais rápido e leve
- Trocar `*/30 * * * *` por `*/5 * * * *` no job `renovacao-check-renewals-30min` (renomear para `-5min`).
- Em `renovacao-check-renewals`: restringir candidatos aos contratos com **inbound nas últimas 6h** (join com whatsapp_messages) OU `sent_at` < 7 dias, para evitar varrer toda a base toda execução.
- Manter `CONCURRENCY=5` e `limit` padrão menor (50) quando vier do cron.

### 2. Handoff automático ao detectar renovado
Em `renovacao-check-renewals`, para cada `renovId` recém-marcado renovado:
- Localizar `whatsapp_conversations` pelo telefone do contrato (já temos `cliente_telefone`).
- Se `queue_key = 'renov_ia'`:
  - `UPDATE` para `queue_key='renovacao'`, `human_handoff=true`, `assigned_to=null`, `assigned_at=null`.
  - Inserir mensagem de sistema (whatsapp_messages tipo internal/note): "📝 Cliente assinou o contrato. Verificar no IXC (contrato {ixc_contrato_id}) e alterar para o plano novo. Quando concluído, digite /plano-ok".

### 3. Comando `/plano-ok` no chat do atendente
Nova edge function `renovacao-ai-finalizar` (POST `{ conversation_id }`):
- Valida auth do atendente (roles: renovacao, supervisor, admin).
- Envia via Cecília: "✅ Tudo certo, {nome}! Seu plano já foi atualizado e a nova velocidade está liberada. Obrigada pela confiança! 💙".
- `UPDATE whatsapp_conversations SET status='closed', outcome='renovado_sucesso', closed_at=now(), closed_by=auth.uid()`.

Hook do webhook (`whatsapp-webhook` outbound do operador): se mensagem do agente começar com `/plano-ok`, intercepta, NÃO envia o texto cru ao cliente e chama `renovacao-ai-finalizar`.

### 4. UI (mínima)
Em `K2TalksAgentWorkspace.tsx`, quando `queue_key='renovacao'` e existe nota de "cliente assinou", mostrar botão **"Plano alterado — finalizar"** que dispara `/plano-ok`. (Comando textual continua funcionando como fallback.)

## Impacto / performance

- Cron a cada 5 min: 12 execuções/hora. Cada execução filtra por inbound recente → tipicamente 0–10 candidatos. Custo IXC: ≤ 50 requisições/hora no pior caso (vs ~150 a cada 30 min hoje).
- Sem nova tabela, sem migração.
- Bot da Cecília fica fora da conversa após handoff (já respeita `human_handoff=true`).

## Detalhes técnicos

Arquivos afetados:
- `supabase/functions/renovacao-check-renewals/index.ts` — filtro de candidatos + handoff
- `supabase/functions/renovacao-ai-finalizar/index.ts` — **novo**
- `supabase/functions/whatsapp-webhook/index.ts` — interceptar `/plano-ok` do agente
- `src/components/k2talks/K2TalksAgentWorkspace.tsx` — botão "Plano alterado"
- `cron.job` — re-agendar para `*/5 * * * *` via `supabase--insert`

Confirma para eu implementar?
