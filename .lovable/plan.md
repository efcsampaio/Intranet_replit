# Atlas Native Coverage Engine

Substitui o pipeline atual (OSM + ViaCEP + descoberta automática) por uma engine onde a **cobertura oficial da NAP** (rua + intervalo de numeração + lado) é a fonte primária, e a Data Stone/IXC atuam apenas como enriquecimento e validação.

## Princípios

- Atlas passa a ser dono da inteligência de cobertura. Data Stone deixa de ser fonte de descoberta e vira apenas enriquecimento (Nome/Telefone/CPF).
- Nenhum módulo do Atlas conhece IXC, K2 ou Data Stone diretamente — tudo por Providers.
- Compatível com qualquer ERP futuro (MK, HubSoft, SGP, etc.).
- Quando **existir** cobertura oficial para a NAP, OSM/ViaCEP não são usados. Fallback só se não houver cobertura cadastrada.

## Novo módulo

```text
src/modules/atlas/coverage/
  providers/
    types.ts                       # interfaces (contrato oficial)
    k2/K2CoverageProvider.ts       # lê cobertura da NAP no ERP K2/IXC (fonte inicial)
    datastone/DataStoneEnrichmentProvider.ts
    k2/K2CustomerValidationProvider.ts
  services/
    AddressGenerator.ts            # gera imóveis candidatos por rua+range+lado
    LeadScorer.ts                  # score comercial
    OpportunityBuilder.ts          # orquestra o pipeline e devolve a fila
  index.ts
```

## Interfaces (contratos)

```ts
interface StreetCoverage {
  rua: string;
  numero_inicial: number;
  numero_final: number;
  lado: "par" | "impar" | "ambos";
  bairro?: string;
  cidade?: string;
  uf?: string;
  cep?: string | null;
}

interface CoverageProvider {
  getCoverageByNap(prefixoNap: string): Promise<StreetCoverage[]>;
}

interface CandidateAddress {
  rua: string; numero: number; lado: "par" | "impar";
  bairro?: string; cidade?: string; uf?: string; cep?: string | null;
  address_key: string;
}

interface EnrichedLead extends CandidateAddress {
  nome?: string; telefone?: string; cpf?: string; email?: string;
  enrichment_source: "datastone" | "none";
}

interface CustomerValidation {
  address_key: string;
  ativo: boolean; cancelado: boolean;
  ultimo_cancelamento?: string | null;
  ja_recebeu_campanha?: boolean;
}

interface LeadEnrichmentProvider {
  enrich(candidates: CandidateAddress[]): Promise<EnrichedLead[]>;
}

interface CustomerValidationProvider {
  validate(candidates: CandidateAddress[]): Promise<CustomerValidation[]>;
}

interface Opportunity extends EnrichedLead {
  score: number;
  posicao: number;
  motivo_score: string[];
  status_cliente: "novo" | "cancelado" | "impactado";
}

interface OpportunityBuilder {
  buildForNap(prefixoNap: string): Promise<{
    total_imoveis: number;
    oportunidades: Opportunity[];
    stats: { descartados_ativos: number; enriquecidos: number; sem_dados: number };
  }>;
}
```

## Fases de implementação

**Fase 1 — CoverageProvider (K2)**
Novo `K2CoverageProvider` lendo cobertura oficial da NAP. Fonte inicial: tabela `nap_faixa_numeracao` (já existe no schema). Se vazia, retorna `[]` e a UI mostra "sem cobertura cadastrada".

**Fase 2 — AddressGenerator**
Serviço puro que expande `StreetCoverage` em `CandidateAddress[]` respeitando lado (passo +2) e `numero_inicial..numero_final`. Cobertura por testes unitários.

**Fase 3 — DataStoneEnrichmentProvider**
Reaproveita edge `datastone-leads` já ajustada (queries CEP+address+UF). Recebe `CandidateAddress[]`, agrupa por CEP/rua, chama a edge, faz match por rua+número. Não descobre endereços — só enriquece.

**Fase 4 — K2CustomerValidationProvider**
Consulta IXC/tabelas locais (`clientes_ixc`, `installation_contacts`, `client_outreach_log`) para marcar ativo/cancelado/impactado. Descarta ativos.

**Fase 5 — LeadScorer**
Score baseado em: histórico de vendas na rua, cancelamentos, ocupação/livres da NAP, nunca-impactado, bairro estratégico.

**Fase 6 — OpportunityBuilder + Fila**
Orquestra fases 1–5 e devolve fila ordenada (score → receita potencial → nunca abordado).

**Fase 7 — Nova edge `atlas-nap-opportunities-native`**
Substitui gradualmente `atlas-nap-eligibility` como fonte da fila comercial. Feature flag no `RadarProvidersContext` para escolher engine (`native` vs `legacy`). NapDetailPanel e Copilot passam a consumir o resultado da nova engine quando a flag estiver ligada.

**Fase 8 — Atlas Copilot**
Copilot exibe: "Esta NAP atende N imóveis. X oportunidades reais. Y nunca clientes. Z cancelados >12m. Receita potencial R$ ...".

## Compatibilidade / migração

- `atlas-nap-eligibility` permanece funcional durante a migração.
- Feature flag `ATLAS_COVERAGE_ENGINE=native|legacy` (default `legacy` até fase 7 validada em NAP piloto — 1095).
- Nenhuma remoção de código legado nesta sprint. Depreciação virá depois que a native cobrir >80% das NAPs com faixa cadastrada.

## Fora de escopo desta sprint

- Popular `nap_faixa_numeracao` em massa (fica com o time de operação / import KMZ).
- UI para editar cobertura da NAP (existe admin básico; melhorias ficam para sprint separada).
- Rewrite completo do Radar Map layers.

## Perguntas antes de implementar

1. **Fonte da cobertura oficial**: confirmo usar `nap_faixa_numeracao` como fonte inicial do `K2CoverageProvider`, ou já existe outra tabela/vinculação preferida (ex.: dentro do IXC)?
2. **NAP piloto**: começamos com a 1095 apenas (com faixa manualmente populada se preciso), ou deseja um lote maior?
3. **Fila comercial**: manter o mesmo painel `NapDetailPanel/OccupancyQueue` atual e apenas trocar a origem dos dados (via feature flag)?