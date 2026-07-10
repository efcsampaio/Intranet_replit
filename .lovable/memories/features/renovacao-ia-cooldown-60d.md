---
name: Renov_IA — cooldown de 60 dias pós-2ª chamada
description: Cliente que recebeu 1ª+2ª chamada Cecília sem renovar só volta ao fluxo em 60 dias
type: feature
---
Regra de negócio da campanha Renov_IA (persona Cecília):

- Cliente passa por **1ª chamada** (`renovacao_presente_mega_v1`).
- Se não renovar dentro de 24h–7d, recebe **2ª chamada** (`renovacao_segunda_chamada_v1`).
- Se após a 2ª chamada não interagir/renovar, entra em **cooldown de 60 dias**.
- Após 60 dias corridos do envio da 2ª chamada, o contrato volta ao **fluxo inicial** (nova 1ª chamada `renovacao_presente_mega_v1`) — recomeça o ciclo do zero.

**Implementação:**
- `renovacao-bulk-pilot` filtra o pool excluindo `ixc_contrato_id`/`renovacao_id` com `renovacao_outreach` de kind `segunda_chamada` (ou template `renovacao_segunda_chamada_v1`) enviado nos últimos 60 dias. Parâmetro `cooldown_pos_segunda_chamada_days` (default 60) permite ajuste manual.
- `renovacao-ai-encerrar-sem-interacao` continua devolvendo o contrato ao final da fila via `ultimo_contato_at=now()`, mas o cooldown de 60d é a barreira efetiva para não reimpactar antes.

**Motivo:** evitar sensação de spam. Cliente que já ouviu duas ofertas em ~7 dias e não se moveu precisa de janela longa antes de nova abordagem.
