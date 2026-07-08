
# Piloto Atlas — Jardim Silvina (09/07)

## Objetivo
Amanhã 09/07 às 09:00 (SP), disparar até 100 oportunidades do Jardim Silvina distribuídas em 5 templates (20 cada), usando os 8 NAPs `3704, 3708, 3711, 3713, 3714, 3720, 3721, 3724`.

## Como funciona (fluxo em 3 passos)

```text
[Passo 1 — Refresh]        [Passo 2 — Seleção]         [Passo 3 — Disparo]
run atlas-nap-opportunities  filtrar 100 opp da fila     cron 09/07 12:00 UTC
para cada um dos 8 NAPs   →  (blacklist, sem outreach → cria 5 campanhas piloto
com target_age=[35,65]       30d, telefone válido)       (uma por template, 20 leads)
                             distribuir 20/template     e roda pilot-dispatch-batch
```

### Passo 1 — Refresh de oportunidades (edge function nova)
**`atlas-piloto-jardim-silvina-refresh`** (service role, admin-only):
- Chama `atlas-nap-opportunities` sequencialmente para os 8 prefixos com `target_age_range=[35,65]`.
- Isso já popula `atlas_opportunities` com CPF, telefone, endereço, idade e score (a função existente faz ViaCEP → Data Stone → enrichment).
- Retorna resumo por NAP: leads gerados, motivo de vazio (se houver).

### Passo 2 — Seleção e criação das 5 campanhas
**`atlas-piloto-jardim-silvina-prepare`** (service role, admin-only):
- Lê `atlas_opportunities WHERE nap_id IN (8 NAPs) AND status='NOVO' AND telefone IS NOT NULL`.
- Aplica filtros extras:
  - Telefone com 10-11 dígitos, DDD válido.
  - `NOT EXISTS` em `crm_blacklist` para o mesmo telefone (usa helper `_shared/blacklist.ts` se existir).
  - `NOT EXISTS` em `client_outreach_log` últimos 30 dias para o mesmo telefone.
  - Dedup por telefone.
- Ordena por `score DESC` e pega até 100.
- **Distribui em 5 buckets de até 20** (round-robin) — se vierem menos que 100, distribui proporcionalmente (spec: "enviar o que conseguir").
- Cria 5 campanhas em `atlas_campaigns` chamando `atlas-maestro-create-campaign` (uma por template):
  - `name`: `Piloto Jardim Silvina — {template_meta_name}`
  - `template_id`: um dos 5 IDs abaixo
  - `source`: `piloto_jardim_silvina`
  - `source_nap_id`: `null` (multi-NAP)
  - `pilot_mode: true`, `max_leads: 20`, `batch_size: 20`, `dry_run: false` após persistir
  - `rules.napIds`: `[3704, ...]`
- Marca `atlas_opportunities.campaign_id` para rastrear.
- Retorna resumo: total selecionado, por template, por NAP, idade média, contagem por gênero (quando existente).

### Passo 3 — Disparo agendado
- `pg_cron` job **`atlas-piloto-jardim-silvina-09jul`**, agendado para **09/07/2026 12:00 UTC** (= 09:00 SP), one-shot:
  - Faz `POST /functions/v1/atlas-maestro-pilot-dispatch-batch` para cada uma das 5 campanhas criadas.
- Após rodar, o job se auto-desagenda (`cron.unschedule`).

## Templates alvo (já mapeados)
| Bucket | Template real | ID |
|---|---|---|
| 1 | `e_desperta_curiosidade` | 08ea5bda-bccd-460b-9101-4260ca07ab8e |
| 2 | `a__60_dias` | 293836ad-18fd-4bda-bc42-c8c57cbff160 |
| 3 | `b__chega_de_esperar` | a75ae60e-6e4e-4a0b-8361-fc405d1a2c01 |
| 4 | `c__internet_sem_dor_de_cabea` | 163ff6d0-3aee-4353-b4d2-f380965a737b |
| 5 | `d__empresa_da_regio` | 8c5938e0-cd08-49cd-90ea-087576d9e576 |

## Detalhes técnicos

**Arquivos novos:**
- `supabase/functions/atlas-piloto-jardim-silvina-refresh/index.ts`
- `supabase/functions/atlas-piloto-jardim-silvina-prepare/index.ts`
- Migração cron: agenda o disparo one-shot para 09/07 12:00 UTC (via `supabase--insert`, pois usa URL/anon key do projeto).

**Filtros idade/sexo:**
- Idade 35-65: aplicada pela própria `atlas-nap-opportunities` via `target_age_range`.
- Sexo M: best-effort. `atlas_opportunities` não tem coluna `gender`. Se `atlas_intelligence` guardar gender por CPF, aplico como filtro secundário; se não, ignoro (spec aceita best-effort).

**Reversibilidade:**
- Se quiser abortar antes das 09:00, basta rodar `SELECT cron.unschedule('atlas-piloto-jardim-silvina-09jul')`.
- Campanhas ficam com `pilot_mode=true` — o dispatcher respeita o teto de 20.

## O que **não** vou tocar
- UI (nenhuma tela nova ou alteração de painel).
- Novos templates (uso os 5 aprovados já em `atlas_wa_templates`).
- Nenhum job existente do Atlas.

## Passos para você depois de aprovar
1. Aprovo o plano → escrevo as 2 edge functions + agendo cron.
2. Executo `refresh` manualmente hoje (para popular a fila) e depois `prepare` (para criar as 5 campanhas em `pilot_mode`).
3. Te devolvo o resumo: quantos leads por template, por NAP, idade média, gênero (se disponível).
4. Cron dispara amanhã 09:00 SP automaticamente.
