
# Atlas · Radar Comercial — Estratégia NAP First

Refatoração conceitual: o mapa deixa de ser "leads espalhados" e passa a ser "portas livres priorizadas". Toda oportunidade nasce de uma NAP, dentro do raio de cobertura, ordenada por Score Comercial.

## 1. Dados e backend

**View nova `nap_commercial` (definer, agregada, sem PII)** consumida pelo Radar:

- `prefixo_nap`, `nome_exibido`, `bairro`, `lat`, `lng`
- `capacidade`, `ocupados`, `livres`, `ocupacao_pct`
- `cancelados_prox_12m` (já existe em `nap_ocupacao`)
- `updated_at`

Reaproveita `nap_ocupacao` + `naps` (não duplica dados IXC).

**Tabela nova `atlas_nap_score`** (cache diário do score, evita recalcular no request):

- `prefixo_nap` (PK), `score` (0–100), `componentes` (jsonb: portas_livres, ocupacao, densidade, leads_elegiveis, cancelados_prox), `computed_at`
- RLS: leitura para role `atlas`; escrita só service_role.

**Edge function `atlas-nap-score-refresh`** (cron a cada 6h): recalcula score por NAP usando view + amostra Data Stone cacheada. Fórmula documentada no código.

**Edge function `atlas-nap-opportunities`** (substitui uso direto do `datastone-leads` na UI):
- Input: `{ prefixo_nap, raio_m, multiplicador }`
- Fluxo: pega lat/lng da NAP → consulta Data Stone por CEP da região → normaliza/deduplica → filtra por distância ≤ raio (Haversine) → remove endereços que já são `clientes_ixc` ativos → ordena por proximidade + score do endereço → devolve top `livres × multiplicador`.
- Retorna também métricas de descarte (fora cobertura / já cliente) p/ Painel Técnico.

## 2. Frontend — camada de serviços

Em `src/modules/atlas/services/`:

- `NapCoverageEngine.ts` — cálculo Haversine, raio configurável, geraCircle GeoJSON.
- `NapCommercialScore.ts` — fórmula pura de score (input agregados, output 0–100 + breakdown). Usada só como fallback client-side; verdade vem de `atlas_nap_score`.
- `NapCapacityAnalyzer.ts` — `livres`, `ocupacao_pct`, categoria (`vazia | saudavel | cheia | esgotada`).
- `LeadWithinCoverageFilter.ts` — filtra array de leads por raio da NAP.
- `OccupancyQueueService.ts` — recebe leads + capacidade + multiplicador, devolve fila top-N ordenada por score.
- `NapOpportunityService.ts` — fachada que orquestra os anteriores e chama `atlas-nap-opportunities`.

Nenhum destes importa Supabase direto; recebem provider via `RadarProvidersContext`.

## 3. Providers — extensões

`providers/types.ts`:

- Novo `NapCommercialProvider` com `listNapsWithMetrics()`, `getNapDetail(prefixo)`, `getNapOpportunities(prefixo, raio, mult)`.
- `LeadProvider` mantém contrato, mas o Radar deixa de chamá-lo diretamente — só o `NapOpportunityService` chama, por NAP.

Implementações K2: `providers/k2/K2NapCommercialProvider.ts` (lê `nap_commercial` + `atlas_nap_score`, chama edge `atlas-nap-opportunities`).

## 4. UI — Radar Comercial

**RadarMap** reformulado:
- Camada NAPs (default on): círculo colorido por `Score` (verde alto → cinza esgotada).
- Camada Área de influência (default on): círculo translúcido do raio.
- Camada Heatmap: gerado só a partir de pontos dentro dos raios (não mais no mapa inteiro).
- Camadas Clientes ativos / cancelados / leads elegíveis: on-demand.

**RadarFilters** (novos controles):
- Slider Raio da NAP (100–1000m, default 300).
- Range Ocupação mínima/máxima.
- Slider Portas livres mínimas.
- Slider Score mínimo.
- Toggle "Somente NAPs com capacidade".
- Input Multiplicador de oportunidades (default 4x).

**Painel da NAP** (`components/NapDetailPanel.tsx`, drawer lateral direito ao clicar):
- Header: nome, bairro, badge score, ocupação com barra.
- Métricas: portas livres, leads elegíveis, ativos, cancelados próximos, oportunidades na fila.
- Ações: `Ver oportunidades` (abre fila), `Centralizar mapa`, `Abrir detalhes`.

**Fila de Ocupação** (`components/OccupancyQueue.tsx`):
- Lista ordenada dos top endereços com posição, endereço, score, mini-badge (fonte Data Stone/K2).

**AtlasTechPanel** — expandir:
- Total NAPs / com capacidade / média ocupação / total portas livres.
- Data Stone: consultados, dentro cobertura, descartados (fora / já cliente), únicos, tempo médio.

## 5. Sidebar / navegação

Não muda: rota `/atlas/radar-comercial` continua. O `AddressSidebar` atual é substituído pelo painel de NAP; busca por endereço passa a resolver "qual NAP cobre este endereço".

## 6. Ordem de entrega

1. Migration: view `nap_commercial` + tabela `atlas_nap_score` + grants + RLS.
2. Edge functions `atlas-nap-score-refresh` e `atlas-nap-opportunities`.
3. Services + `NapCommercialProvider` (K2) + fallback mock.
4. UI: RadarMap novo, filtros, painel NAP, fila de ocupação.
5. AtlasTechPanel expandido + cron do score.

## Fora deste escopo

- Ranking cross-NAP para "onde alocar equipe hoje" (fica pra próxima iteração usando `atlas_nap_score`).
- Disparo de WhatsApp / integração comercial (segue combinado: só visualização).
- Alteração no Mapa de NAPs existente fora do Atlas.

## Confirmações necessárias

- Raio default 300m e multiplicador 4x — ok manter como default global editável no filtro?
- Score cacheado (refresh 6h) vs. recomputado a cada request — plano usa cache; ok?
