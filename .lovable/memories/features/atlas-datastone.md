---
name: Atlas Data Stone integration
description: Como o Radar Comercial fala com a API Data Stone (edge function datastone-leads, provider, normalização, dedupe, feature flag)
type: feature
---
Radar Comercial (Projeto Atlas) — integração Data Stone v1

- Backend: edge function `datastone-leads` (`supabase/functions/datastone-leads/index.ts`). Nunca chamar a API Data Stone direto do frontend.
  - Secrets: `DATASTONE_API_KEY` (obrigatório), `DATASTONE_BASE_URL` (default `https://api.datastone.com.br/v1`).
  - Endpoint upstream: `GET /persons/search/?zip_code=<CEP>` com header `Authorization: Token <key>`.
  - Auth: exige usuário com `profiles.extra_sidebar_items` contendo `'atlas'` OU role `admin`. Mesmo gate usado no menu.
  - Input: `{ ceps: string[], bbox?: {...} }` (máx 50 CEPs por chamada, concorrência interna 4).
  - Normaliza item → NormalizedLead, deduplica por `address_key = cep|logradouro|numero|complemento` (Casa/Apto11/Apto12 são unidades separadas), agrupa moradores.
  - Cruza com `clientes_ixc` por CEP + address_key e marca `cliente_ativo_k2` (não remove — o mapper `LeadEnrichmentMapper.splitByK2` separa no frontend).
  - Loga em `datastone_query_log` (tabela criada com RLS restrita a atlas/admin).
- Frontend: `src/modules/atlas/providers/datastone/`
  - `AddressNormalizer`, `AddressDeduplicator`, `LeadEnrichmentMapper`, `DataStoneLeadProvider`.
  - Feature flag em `providers/leadProviderFlag.ts` (localStorage `atlas.leadProvider` = mock|datastone). `RadarProvidersContext` escuta o evento `atlas:leadProviderChanged`.
  - `DataStoneLeadProvider.listByBBox` retorna [] (Data Stone é orientado a CEP). Consultas reais só via `listByCeps` chamado pelo `AtlasTechPanel`.
- UI: `AtlasTechPanel` (dentro da página Radar) mostra provider ativo, switch para alternar, input de CEPs, KPIs (consultas, leads, únicos, removidos, erros, tempo médio) e as últimas 20 linhas do log. Em erro faz fallback automático para mock via `setActiveLeadProvider("mock")`.
- Escopo v1: SEM disparo de WhatsApp. Apenas consulta, normaliza, deduplica e plota leads extras no mapa (círculos roxos).
