---
name: K2Cob baseline inadimplência mensal
description: Como construir a safra fechada de inadimplência (baseline + retidos) todo início de mês, filtros IXC e invariantes do card
type: feature
---

# Baseline de inadimplência K2Cob (safra do mês fechado)

Objetivo: preservar o número REAL de títulos inadimplentes na foto do fechamento do mês (ex.: 01/07 = 3.346 títulos / R$X) e acompanhar quanto a equipe de retenção retém ao longo do mês seguinte. O card mostra:

- `projetado (fixo)` = baseline_titulos (nunca muda depois do build)
- `retidos` = títulos da safra já pagos (data_pagamento > fim_do_mes)
- `restante` = projetado − retidos
- Invariante: `retidos + restante = projetado` sempre.

## Tabela

`k2cob_inadimplencia_baseline` — PK (ano, mes, id_titulo). Guarda valor, data_vencimento, data_pagamento, contrato_status.

## Edge function

`supabase/functions/k2cob-inadimplencia-baseline/index.ts`

Actions:
- `?action=probe` — devolve 1 registro cru do IXC (debug de campos)
- `?action=build&ano=&mes=` — constrói a safra do mês (idempotente, upsert)
- `?action=refresh&ano=&mes=` — reconsulta os id_titulo no IXC e atualiza `data_pagamento` (roda diariamente)
- GET default `?ano=&mes=` — stats + curva diária (paginado 1000/1000 pra escapar do cap do PostgREST)

## Filtros IXC no build (regra oficial)

Janela do "mês IXC" = `rangeForMonth(ano, mes)`:
- fim = último dia do mês, com **rollover pra frente** se cair fim de semana
- início = dia seguinte ao fim do mês anterior (mesmo rollover)

Faz **2 queries** em `/fn_areceber` (paginação rp=500) e deduplica por id:

A) Ainda inadimplentes hoje:
```
data_vencimento >= from
data_vencimento <= to
status = 'A'
```

B) Já pagos APÓS o fechamento (retidos históricos):
```
data_vencimento >= from
data_vencimento <= to
pagamento_data > to
```

Depois valida contrato em `/cliente_contrato` filtrando `status = 'A'` (id_contrato efetivo = `id_contrato` ou `id_contrato_avulso`).

Campo de pagamento no IXC: `pagamento_data` (preferencial) → `baixa_data` → `credito_data`. Ignorar `0000-00-00`.

## Rotina mensal (fazer todo dia 1º)

1. Rodar `?action=build&ano=<ano>&mes=<mes_anterior>` uma vez logo depois do virar do mês (safra fica congelada).
2. Agendar `?action=refresh` diário (pg_cron) pra manter `data_pagamento` atualizado ao longo do mês corrente.
3. Card `K2CobProjecoesCards` já lê via `useK2CobInadimplenciaBaselineStats(ano, mes)` — só passar o mês anterior.

## Gotchas

- **Nunca** reconstruir a safra depois do dia 1º com filtros diferentes — muda o denominador e quebra a leitura de performance de retenção.
- Stats DEVE paginar manualmente com `.range()`; sem isso, PostgREST corta em 1000 e o card mostra número errado.
- `build` é idempotente (upsert onConflict ano,mes,id_titulo), mas se rodar de novo pode reduzir a base caso o IXC tenha mudado status — preferir `refresh` no dia a dia.
