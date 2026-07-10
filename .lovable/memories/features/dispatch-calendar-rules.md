---
name: Regras do calendário de disparos K2 Network
description: Quando D-1 e Sorte Última Chamada podem ser agendados e para qual público
type: feature
---
Grandes datas de vencimento K2 Network: **5, 10, 15, 23, 30**.

**Lembrete D-1 (`lembrete_d1`)**
- Só ocorre no dia útil anterior a uma grande data (véspera de 5/10/15/23/30). Se a véspera cair em domingo, recua para sábado.
- NÃO agendar em dias que não sejam véspera de grande data.
- Público: clientes ativos, sem qualquer boleto em atraso em aberto, com o boleto da grande data a vencer em aberto. Já filtrado pelo `lembrete-vencimento-sync` (exclui `contratosEmAtraso` e `contratosPagosMes`).

**Sorte Última Chamada (`sorte_ultima_chamada`)**
- Só ocorre no próprio dia da grande data (5, 10, 15, 23, 30).
- NÃO agendar em dias que não sejam grande data.
- Público: mesmos alvos do D-1 (ativos, sem atraso, boleto em aberto) que receberam o D-1 e ainda não interagiram (encerrado_bot=false, sem clique em PIX/atendente).

Ao atualizar `dispatch_calendar_schedule`, sempre cruzar com o universo real em `lembrete_vencimento_alvo` por `data_vencimento`, não usar caps chutados.
