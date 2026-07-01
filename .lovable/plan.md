
## Objetivo

Criar uma aba **Last Mile** dentro de `/ti` com um panorama dos equipamentos em comodato na casa do cliente (ONT, roteador, ONU) — o que temos instalado, quais modelos concentram problemas, e correlação com chamados/reclamações/cancelamentos. Sincronização pesada roda de madrugada; o painel só consulta a base local (rápido).

## Fonte dos dados no IXC

Baseado no print (Relatórios contratos → Comodato):
- Endpoint principal: `/cliente_contrato_comodato` (ou similar) — traz `id_cliente`, `id_contrato`, `id_produto`, `mac`, `serial`, `status` (Emprestado/Devolvido/Baixa), `data_comodato`.
- Filtrar `status = 'E'` (Emprestado) para pegar apenas equipamento **na casa do cliente**.
- `/produto` para obter modelo/descrição/marca.
- Cruzar `id_cliente/id_contrato` com:
  - OS: `su_oss_chamado` (assuntos técnicos) — abertos e finalizados nos últimos 30/60/90 dias.
  - Atendimentos: `su_ticket` (reclamações via canal).
  - Cancelamentos: contratos com status `D`/`I` ou OS "Abordagem Inicial do Cancelamento" — reaproveita cache que o K2Cob já sincroniza.

Descoberta prévia: rodar `ixc-list-any` para confirmar o endpoint exato de comodato e os campos disponíveis antes de finalizar o schema (endpoints candidatos: `cliente_contrato_comodato`, `comodato`, `fn_areceber` não; provavelmente `cliente_contrato_comodato`).

## Schema (migração)

```sql
-- Cadastro de modelos consolidados (15-20 modelos)
create table public.last_mile_equipamento_modelo (
  id uuid primary key default gen_random_uuid(),
  ixc_produto_id text unique,        -- id do produto no IXC
  descricao text not null,
  categoria text,                    -- 'ONT' | 'ROTEADOR' | 'ONU' | 'OUTRO' (classificação automática por regex + override manual)
  fabricante text,
  ativo boolean default true,
  created_at timestamptz default now()
);

-- Snapshot atual do parque instalado (1 linha por equipamento na casa do cliente)
create table public.last_mile_equipamento (
  id uuid primary key default gen_random_uuid(),
  ixc_comodato_id text unique not null,
  ixc_cliente_id text not null,
  ixc_contrato_id text,
  ixc_produto_id text,
  modelo_id uuid references public.last_mile_equipamento_modelo(id),
  mac text,
  serial text,
  status_comodato text,              -- E/D/B
  data_comodato date,
  contrato_status text,              -- A/D/I do contrato (para saber se cliente segue ativo)
  cliente_nome text,
  cliente_telefone text,
  -- métricas pré-calculadas pelo cron para o painel ficar barato:
  os_abertas_30d int default 0,
  os_totais_90d int default 0,
  atendimentos_90d int default 0,
  cancelamento_flag boolean default false,
  ultima_os_at timestamptz,
  synced_at timestamptz default now()
);
create index on public.last_mile_equipamento (modelo_id);
create index on public.last_mile_equipamento (ixc_cliente_id);

grant select on public.last_mile_equipamento_modelo to authenticated;
grant select on public.last_mile_equipamento to authenticated;
grant all on public.last_mile_equipamento_modelo to service_role;
grant all on public.last_mile_equipamento to service_role;

alter table public.last_mile_equipamento_modelo enable row level security;
alter table public.last_mile_equipamento enable row level security;

create policy "TI/admin lê modelos" on public.last_mile_equipamento_modelo
  for select to authenticated
  using (public.has_role(auth.uid(),'admin') or public.has_role(auth.uid(),'ti') or public.has_role(auth.uid(),'supervisor'));

create policy "TI/admin lê parque" on public.last_mile_equipamento
  for select to authenticated
  using (public.has_role(auth.uid(),'admin') or public.has_role(auth.uid(),'ti') or public.has_role(auth.uid(),'supervisor'));

-- run log
create table public.last_mile_sync_runs (
  id uuid primary key default gen_random_uuid(),
  started_at timestamptz default now(),
  finished_at timestamptz,
  status text,                       -- running/success/error
  processados int default 0,
  novos int default 0,
  atualizados int default 0,
  erros int default 0,
  mensagem text
);
grant select on public.last_mile_sync_runs to authenticated;
grant all on public.last_mile_sync_runs to service_role;
alter table public.last_mile_sync_runs enable row level security;
create policy "TI lê runs" on public.last_mile_sync_runs
  for select to authenticated
  using (public.has_role(auth.uid(),'admin') or public.has_role(auth.uid(),'ti'));
```

## Edge functions

1. `last-mile-sync-parque` — full sync noturno.
   - Paginação em `cliente_contrato_comodato` (rp=500) filtrando `status=E`.
   - Upsert em `last_mile_equipamento_modelo` (categoria auto por regex sobre descrição: `/ONT/i`, `/ROTEADOR|WIFI|MESH/i`, `/ONU/i`).
   - Upsert em `last_mile_equipamento`.
   - Complementa `cliente_nome/telefone` via join com `clientes_ixc` (evita chamada extra).
   - Grava `last_mile_sync_runs`.

2. `last-mile-sync-metricas` — roda logo depois.
   - Para cada `ixc_cliente_id/contrato_id`, agrega `su_oss_chamado` (30/90d) e `su_ticket` (90d) a partir do IXC (batched).
   - Marca `cancelamento_flag` se `contrato_status in ('D','I')` ou existe OS "Abordagem Inicial do Cancelamento" finalizada.
   - Atualiza colunas pré-calculadas.

3. Cron via `pg_cron` diário 03:00 SP → dispara `last-mile-sync-parque` e, na sequência, `last-mile-sync-metricas`.

4. `last-mile-sync-now` (opcional, botão manual): dispara os dois em foreground para uso do TI.

## UI

Arquivos novos:
- `src/hooks/useLastMile.ts` — queries agregadas.
- `src/components/lastmile/LastMilePanel.tsx` — container.
- `src/components/lastmile/LastMileKpis.tsx` — cards: Total instalado, ONTs, Roteadores, Modelos ativos, Última sync.
- `src/components/lastmile/LastMileModelosTable.tsx` — tabela por modelo: qtd instalada, % OS abertas, taxa de cancelamento; ordenável.
- `src/components/lastmile/LastMileEquipamentosModal.tsx` — drilldown por modelo (paginação 20, busca por MAC/serial/cliente, export CSV).
- `src/components/lastmile/LastMileSyncBadge.tsx` — status + botão "Sincronizar agora" (admin/TI).

Alteração em `src/pages/TI.tsx`:
- Adicionar `<TabsTrigger value="last-mile">` com ícone `Router`/`Cable`.
- `<TabsContent value="last-mile">` renderiza `<LastMilePanel />`.

Layout segue o padrão `crm-scope` já usado na página.

## Passos de execução

1. Descobrir endpoint/campos reais de comodato via `ixc-list-any` (`ep=cliente_contrato_comodato`).
2. Migração das 3 tabelas + policies + grants.
3. Implementar `last-mile-sync-parque` e testar com `rp=50` limitando 1 página.
4. Implementar `last-mile-sync-metricas` (batches de 200 clientes por vez).
5. UI (aba + KPIs + tabela por modelo + drilldown).
6. Cron 03:00 SP.
7. Rodar sync manual, validar números, ajustar categorização de modelos.

## Notas técnicas

- Base grande (~15-20k contratos ativos): tudo pré-agregado por cron, front só faz `select ... group by modelo` com índices.
- Nada pesado é chamado ao abrir a aba.
- Categorização inicial dos modelos é automática, mas deixamos campo `categoria` editável (fase 2 opcional — admin de modelos).
- Reaproveitamos `has_role` e `clientes_ixc` já existentes.

Pronto para prosseguir?
