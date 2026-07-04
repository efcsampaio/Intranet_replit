## Objetivo

1. Consolidar a **estimativa real de disparos Renov_IA para amanhã (sábado 04/07)** por fonte/cron.
2. **Ampliar o `renovacao-bulk-pilot`** para também alcançar contratos em `em_negociacao` e `aguardando_novo_contato` (base "reciclável"), com cooldown para evitar spam.

---

## Parte 1 — Estimativa amanhã (o que já é fato)

### Base "200 MEGAS" (piloto ATIVO hoje — 825 disparos)

| Fonte | Cron | Elegíveis agora | Estimativa amanhã |
|---|---|---|---|
| `bulk-pilot` (novos `pendente`) | horário comercial | **0** | 0 |
| `renovacao-ai-segunda-chamada` (24h-168h após 1º toque) | 9h-18h seg-sex | **470 candidatos** | 0 sábado (janela é dias úteis) |
| `renovacao-ai-reengajar` (conversas silenciosas) | horário comercial | 1.045 conversas abertas | ~0-50 (só quem entra em silêncio dentro do dia) |
| `renovacao-ai-encerrar-sem-interacao` | limpeza | ~centenas | não gera disparo (encerra) |

**Total esperado 200 MEGAS amanhã (sábado):** próximo de **0** — segunda-chamada e reengajar não rodam em fim de semana pela janela Meta.

### Base "200 MEGAS PLUS" (mailing virgem — piloto NOVO)

| Fonte | Cron | Elegíveis | Estimativa amanhã |
|---|---|---|---|
| `renovacao-enrich-phone-bulk` (enriquece IXC) | 02h/03h/04h SP | 762 sem telefone | ~650-720 telefones novos |
| `bulk-pilot` (dispara após enriquecer) | horário comercial | 0 hoje → ~650-720 pós-enrich | **~0 sábado** (mesma restrição de janela) |

**Total esperado 200 MEGAS PLUS amanhã (sábado):** enriquecimento acontece de madrugada, mas o disparo em si só vai começar **segunda-feira 06/07** se o `bulk-pilot` só rodar em dias úteis.

### Total consolidado amanhã (sábado)

- **Renov_IA:** provavelmente ~0 disparos (todas as engines respeitam janela dias úteis 9h-18h)
- **Lembrete D-1:** 1.089 pendentes às 10h SP (sábado é dia útil pra lembrete, e vencimento 05/07 domingo empurrou pra 04/07)

> Confirmarei antes de implementar: se `bulk-pilot` **está** ativo aos sábados (não vi essa restrição no código), o número muda drasticamente. Vou verificar isso na primeira execução da task.

---

## Parte 2 — Ampliar `bulk-pilot` para base reciclável

### Problema

O filtro atual do `renovacao-bulk-pilot` é rígido:
```
status_negociacao = 'pendente'
```

Isso exclui **1.065 contratos "200 MEGAS"** que já foram tocados alguma vez:
- 1.047 em `em_negociacao` (respondeu algo mas não fechou)
- 18 em `aguardando_novo_contato` (parou de responder)

Esses contratos ficam órfãos entre os crons especializados: o `segunda-chamada` só toca uma vez, o `reengajar` só age em silêncio dentro da mesma conversa aberta. Passado esse ciclo, o contrato "morre" sem novo disparo.

### Mudança proposta

Ampliar o filtro do `bulk-pilot` para considerar 3 status, com **cooldown por status** (evita repetir logo em seguida):

| status_negociacao | Cooldown mínimo desde `ultimo_contato_at` |
|---|---|
| `pendente` | sem cooldown (comportamento atual) |
| `em_negociacao` | **≥ 14 dias** |
| `aguardando_novo_contato` | **≥ 21 dias** |

Também aceito por body param `include_recycled: boolean` (default `true`) para permitir desligar rápido se der problema. E `cooldown_em_negociacao_days` / `cooldown_aguardando_days` overrideáveis.

### Ordenação

Mantém `ORDER BY ultimo_contato_at ASC NULLS FIRST` — quem nunca falou vem primeiro, quem foi tocado há mais tempo vem em seguida, recém-tocados no fim.

### Guard-rails

- Continua respeitando o `renovacao_outreach` do dia (não dispara 2× no mesmo dia).
- Continua respeitando `crm_blacklist` e cooldown global de outbound (via `_shared/outbound-guard.ts`).
- Adiciona label `metadata.kind = 'reciclagem'` no `renovacao_outreach` para telemetria — permite medir se reciclagem converte pior/melhor que virgem.

---

## Arquivos modificados

- `supabase/functions/renovacao-bulk-pilot/index.ts` — ampliar query do pool + parâmetros de cooldown + tag de reciclagem no log.

Nenhuma mudança de schema, nenhuma mudança em frontend.

---

## Como validar

1. Rodar `dry_run: true` com `plano_nome: "200 MEGAS"` e ver quantos entram na lista (esperado > 0 agora que `em_negociacao` está incluso).
2. Rodar 1 lote pequeno (`limit: 30`) fora da janela crítica.
3. Conferir na `renovacao_outreach` a distribuição de `metadata->>kind` (virgem vs reciclagem).

## Fora de escopo

- Não vou mexer nos crons especializados (`segunda-chamada`, `reengajar`, `encerrar`).
- Não vou alterar a janela dias úteis do `bulk-pilot` (se estiver ativa) — se você quiser rodar aos sábados, tratamos em turno separado.
