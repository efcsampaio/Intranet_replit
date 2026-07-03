## Escopo

Retomar a ferramenta Lembrete D-1 alinhada às regras enviadas:

- Persona única: **Isabela** (a mesma do K2Cob). Removo referências a "Sofia".
- Base K2 tem **5 datas fixas de vencimento**: dias **5, 10, 15, 23 e 30** (confirmei via `k2cob_titulos_historico`).
- **Data de disparo** = último dia útil (seg–sáb) anterior ao vencimento; domingo empurra vencimento pra segunda, então disparo cai no sábado (ex.: vencimento 05/jul/dom → sábado 04/jul).
- Template novo Sorte em Dia com header vídeo (você anexa depois na Meta) e 2 botões: **Clique para gerar PIX** / **Falar com atendente**.
- Fluxos de ação após o clique (PIX ou atendente) reescritos conforme especificação.
- Alerta visual vermelho na conversa K2Cob quando handoff for por insatisfação/risco de churn.

## Mudanças no backend

### 1. Schema (migração)

- `lembrete_vencimento_alvo`:
  - `data_disparo date` (índice) — dia útil calculado pelo sync.
  - `encerrado_bot boolean default false` + `motivo_encerramento text` — para bloquear novas respostas do bot após PIX enviado.
- `k2cob_conversations`:
  - `prioridade text` (`normal` | `alta`) default `normal` — badge vermelha na UI.

### 2. `lembrete-vencimento-sync`

- Passa a buscar títulos cujo `data_vencimento` esteja nos próximos ~10 dias e caia nos dias 5/10/15/23/30.
- Calcula `data_disparo` = último dia útil (seg–sáb, pula domingo) anterior ao vencimento.
- Mantém filtro "pula quem já tem título vencido em aberto" (esse é K2Cob).
- Upsert por `(ixc_contract_id, data_vencimento)`.

### 3. `lembrete-vencimento-dispatch`

- Seleciona apenas alvos com `data_disparo = hoje` (SP) e `dispatch_status='pending'`.
- Novo template: `k2_isabela_lembrete_d1` (nome tentativo — payload deixado pronto pra você aprovar na Meta) com **header video**, 1 variável (`{{nome}}`) no body e 2 botões quick-reply.
- Registra a mensagem espelhada na `whatsapp_messages` já com o texto renderizado da campanha Sorte em Dia.

### 4. `lembrete-vencimento-ai-respond`

- Persona **Isabela** (unifica com K2Cob; removo strings da Sofia).
- Botão **PIX**: gera/reutiliza PIX, envia código, envia mensagem de agradecimento reforçando a campanha Sorte em Dia + link `https://wa.me/5508005912660`, marca `encerrado_bot=true`/`motivo='cliente_solicitou_pix'`, ignora mensagens seguintes nesse canal.
- Botão **Atendente**: Isabela conduz a conversa, tenta resolver. Se detectar intenção de handoff (dúvida financeira, pedido de negociação, desconto, cancelamento etc.), transfere para fila **k2cob** carregando o histórico + resumo.
- Se LLM identificar tom de **insatisfação/nervoso/risco de churn** (nova tool `handoff_cobranca_alerta`), abre conversa em `k2cob_conversations` com `prioridade='alta'`.

### 5. Cron (uma vez, insert manual — contém URL + anon key)

- 09:30 SP → chama `lembrete-vencimento-sync` (popula alvos do dia).
- 10:00 SP → chama `lembrete-vencimento-dispatch` em lotes.

## Mudanças no frontend

- `K2CobChatPanel` / lista de conversas K2Cob: badge vermelha + borda destacada quando `prioridade='alta'`.
- Sem novas telas — a fila `lembrete_d1` existente em K2Talks continua funcionando (`K2TalksQueueDetail` já resolve nomes via `lembrete_vencimento_alvo`).

## Fora do escopo desta rodada

- Upload/registro do vídeo na Meta (você anexará ao aprovar o template).
- Ajuste fino do copy do handoff visual (badge simples primeiro; push ao supervisor fica pra próxima se quiser).

## Entregável extra

Documento curto no chat com o **payload JSON pronto** do template `k2_isabela_lembrete_d1` (texto + botões + header video) para você colar no Meta Business Manager.
