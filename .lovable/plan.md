
# Projeto Atlas — Módulo Radar Comercial (v1)

## Visão

Nova rota `/atlas/radar-comercial` dentro do menu **Comercial**, visível **apenas para o usuário Edson**. É o primeiro módulo de uma futura plataforma SaaS de Inteligência Geográfica para ISPs (Projeto Atlas). Nomenclatura interna adotada:

- **Plataforma:** Atlas
- **Módulo v1:** Radar Comercial
- Futuros irmãos: Radar Financeiro, Técnico, Expansão, Churn, Executivo (fora de escopo agora, mas o namespace `/atlas/*` fica reservado).

Reutiliza o Mapa de NAPs existente (`DevMapaLeve.tsx`), sem duplicar código: extraímos os primitivos de mapa em componentes compartilhados.

## Escopo v1 (o que o usuário verá)

Página fullscreen com:

1. **Header/Search:** busca por Rua, CEP, Cliente, Lead, NAP.
2. **Dashboard superior:** 5 cards — Leads encontrados, Leads qualificados, Campanhas ativas, Conversão, Clientes adquiridos (dados mockados via provider).
3. **Painel lateral esquerdo (filtros):** Cidade, Bairro, NAP, Cobertura, Portas livres, Disponibilidade, Lead Score, Clientes ativos, Clientes cancelados, Status da campanha, Raio. Estrutura extensível.
4. **Mapa central (fullscreen):** herda visual do Mapa de NAPs. Suporta múltiplas camadas toggláveis:
   - Clientes ativos (verde) — dados reais K2 via provider
   - Clientes cancelados (laranja) — mock
   - Leads (azul) — mock
   - Sem cobertura (cinza) — derivado do NapProvider
   - Potencial comercial (roxo) — derivado (cobertura + baixa ocupação)
   - **Heatmap de oportunidade** (padrão ligado). Endereços individuais só carregam ao clicar/zoom em região.
5. **Painel lateral direito (endereço):** ao clicar num endereço/pin abre com Cobertura, NAP, Distância da NAP, Portas livres, Lead Score, Cliente K2 (sim/não), Cliente antigo, Última campanha, Moradores conhecidos. Botões: Visualizar, Enviar WhatsApp, Adicionar Campanha (stubs que só abrem toast v1).

Dados podem ser 100% mockados na v1, com exceção do que já está pronto (NAPs, coordenadas de clientes) — usamos o real quando o provider real existe.

## Controle de acesso

Não hardcodar "Edson". Usar o sistema `role_permissions` já existente:

- Adicionar entrada de permissão `route:/atlas/radar-comercial` (e um "grupo" `atlas` para expansão futura).
- Migração idempotente que concede a rota apenas ao role/usuário do Edson (buscar por `profiles.nome ilike 'edson%'`).
- `ProtectedRoute` + `DashboardSidebar` já checam `useRolePermissions` — item de menu só aparece para quem tem a permissão.

Nenhum `if (user === 'edson')` no código. Se amanhã quisermos liberar para outros, é 1 linha na tabela.

## Arquitetura — Providers

Toda a página consome dados via `useRadarProviders()` (context). Cada provider é uma **interface TS** com implementação inicial "K2Supabase" (usa nossos hooks/tabelas atuais) e uma "Mock" (dados fake) selecionável por env/config.

Interfaces criadas em `src/modules/atlas/providers/`:

- `CustomerProvider` — clientes ativos/cancelados por bbox
- `NapProvider` — NAPs, ocupação, cobertura (wrap dos hooks já existentes)
- `CoverageProvider` — polígonos/áreas de cobertura
- `LeadProvider` — leads (mock v1)
- `CampaignProvider` — campanhas ativas (mock v1)
- `AddressProvider` — busca/detalhe de endereço (Google Maps + OSM via connector)
- `MapsProvider` — abstrai o motor de mapa (v1: o mesmo que o Mapa de NAPs usa)
- `AIProvider` — futuro (LeadScore) — stub que devolve score determinístico
- `ERPProvider` — meta-interface (v1 só K2/IXC; futuros: MK, HubSoft, Voalle, SGP, etc.)

Cada interface fica num arquivo pequeno. Nenhum componente visual importa `supabase` direto — sempre passa por provider. Isso é o que destrava multi-tenant/SaaS depois.

## Multi-tenant (preparação, sem implementar full)

- Todo provider recebe `tenantId` no construtor (v1: constante `"k2"`).
- Um `TenantContext` no topo da árvore expõe `tenantId` — hoje sempre `"k2"`, amanhã vem do subdomínio/JWT.
- Nenhuma query nova hardcoda "K2" ou empresa_id fixo dentro dos componentes.

## Estrutura de arquivos

```text
src/modules/atlas/
  index.ts                          # exports públicos do módulo
  tenant/
    TenantContext.tsx
  providers/
    types.ts                        # todas as interfaces
    RadarProvidersContext.tsx       # useRadarProviders()
    k2/
      K2CustomerProvider.ts
      K2NapProvider.ts
      K2CoverageProvider.ts
      K2AddressProvider.ts
    mock/
      MockLeadProvider.ts
      MockCampaignProvider.ts
      MockAIProvider.ts
  shared/
    map/                            # primitivos reutilizáveis extraídos do Mapa de NAPs
      BaseMap.tsx
      MapLayerToggle.tsx
      HeatmapLayer.tsx
      NapMarkers.tsx
      CustomerMarkers.tsx
  radar-comercial/
    RadarComercialPage.tsx          # composição da tela
    components/
      RadarDashboard.tsx            # 5 cards KPI
      RadarSearchBar.tsx
      RadarFilters.tsx              # painel esquerdo
      RadarMap.tsx                  # usa BaseMap + camadas
      CoverageLayer.tsx
      OpportunityLayer.tsx
      AddressSidebar.tsx            # painel direito
      LeadCard.tsx
      CampaignPanel.tsx
      LeadScoreBadge.tsx
    hooks/
      useRadarFilters.ts
      useRadarKpis.ts
      useAddressDetail.ts
```

Nenhum componente novo passa de ~250 linhas.

## Refactor do Mapa de NAPs (não-quebra)

`DevMapaLeve.tsx` é grande. Não vamos reescrevê-lo agora. Extraímos apenas o que o Radar precisa (BaseMap, HeatmapLayer, MapLayerToggle) para `shared/map/*` e o `DevMapaLeve` continua funcionando importando desses novos primitivos. Zero mudança visual no mapa existente.

## Rota, menu, permissões

- `src/App.tsx`: nova rota `path: "/atlas/radar-comercial"` protegida.
- `DashboardSidebar`: item "Radar Comercial" dentro do grupo "Comercial", com ícone `Radar` (lucide) — só renderiza se `hasPermission("route:/atlas/radar-comercial")`.
- Migração SQL: insere a permissão e concede ao usuário Edson via `role_permissions`.

## Dados: real vs. mock (v1)

| Camada             | Fonte v1                                   |
| ------------------ | ------------------------------------------ |
| NAPs / ocupação    | Real (hooks/tabelas existentes)            |
| Clientes ativos    | Real (`clientes_geolocalizacao`)           |
| Clientes cancelados| Mock                                        |
| Leads              | Mock (gerador determinístico por bbox)     |
| Heatmap oportunidade | Derivado (cobertura ∧ ocupação < 60%)   |
| Campanhas          | Mock                                        |
| Lead Score         | Mock (hash determinístico do endereço)     |
| Busca endereço/CEP | Google Maps connector (já disponível)      |

Tudo que é mock vive só dentro do provider mock — trocar por real depois é reimplementar 1 arquivo.

## Fora do escopo desta v1

- Integrações reais com Data Stone, WhatsApp send, CRM externo, OpenAI.
- Outros Radares (Financeiro, Técnico, etc.).
- UI multi-tenant (troca de tenant). Só a base arquitetural.
- Editor de campanhas.
- Backend novo (edge functions novas). Só se necessário no meio do caminho e mesmo assim mínimo.

## Detalhes técnicos

- Design system: reutiliza tokens `k2-cyan`, `bg-slate-900/60`, `border-white/10`, `Card`, `Button` — nada de cores hardcoded. Fica idêntico visualmente à intranet.
- Heatmap: Leaflet.heat (mesma stack do mapa atual) — a lib já está no bundle do DevMapaLeve; se não estiver, instalar `leaflet.heat`.
- Filtros: estado local no `RadarComercialPage` + URL params (deep-link). Debounce 300ms.
- Performance: providers retornam por bounding box + limit; heatmap agrega no cliente com quadtree simples para <50k pontos.
- Testes: nenhum novo (fora de escopo). Só typecheck limpo.

## Entrega em passos (single PR mental)

1. Migração de permissão + concessão ao Edson.
2. `src/modules/atlas/` scaffold (tenant, provider types, contexts, mocks).
3. Extrair primitivos do mapa para `shared/map/`.
4. Providers K2 (customer, nap, coverage, address).
5. `RadarComercialPage` + subcomponentes.
6. Rota + item de menu gated.
7. Verificação: build limpo, item de menu não aparece para outros usuários (query no DB), Edson vê tudo.

## Observação sobre o nome

Adotado: **Atlas** como plataforma, **Radar Comercial** como módulo. Rotas ficam `/atlas/<radar>` para deixar o namespace pronto sem prometer nada além do Radar Comercial nesta entrega.
