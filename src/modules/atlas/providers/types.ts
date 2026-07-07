// Atlas — interfaces de Providers.
// Nenhum componente visual deve importar Supabase/IXC/etc diretamente.
// Toda obtenção de dados passa por um destes contratos, permitindo
// substituir por outros ERPs (MK, HubSoft, Voalle, SGP, ...) sem mudar UI.

export interface LatLng {
  lat: number;
  lng: number;
}

export interface BoundingBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

// ---------- Clientes ----------
export type CustomerStatus = "ativo" | "cancelado";

export interface CustomerPoint {
  id: string;
  lat: number;
  lng: number;
  status: CustomerStatus;
  nome?: string;
  endereco?: string;
  plano?: string;
  ultimo_pagamento?: string | null;
}

export interface CustomerProvider {
  listByBBox(bbox: BoundingBox, opts?: { status?: CustomerStatus; limit?: number }): Promise<CustomerPoint[]>;
}

// ---------- NAPs / Infraestrutura ----------
export interface NapPoint {
  id: string;
  prefixo: string;
  lat: number;
  lng: number;
  capacidade: number;
  ocupacao: number;
  portas_livres: number;
  ocupacao_pct: number | null;
  bairro?: string | null;
}

export interface NapProvider {
  listByBBox(bbox: BoundingBox, opts?: { limit?: number }): Promise<NapPoint[]>;
}

// ---------- NAP Commercial (Estratégia NAP First) ----------
export interface NapCommercialMetrics {
  prefixo_nap: string;
  nome_exibido: string;
  bairro: string | null;
  lat: number;
  lng: number;
  capacidade: number;
  ocupados: number;
  livres: number;
  ocupacao_pct: number | null;
  cancelados_prox_12m: number;
  score: number;
  score_componentes?: Record<string, number>;
}

export interface NapOpportunityItem {
  address_key: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
  cep: string;
  latitude: number | null;
  longitude: number | null;
  distancia_m: number | null;
  score: number;
  cliente_ativo_k2: boolean;
  posicao?: number;
}

export interface NapOpportunitiesResponse {
  nap: NapCommercialMetrics;
  opportunities: NapOpportunityItem[];
  stats: {
    leads_returned: number;
    unique_addresses: number;
    dentro_cobertura: number;
    fora_cobertura: number;
    ja_clientes: number;
    ceps: number;
    duration_ms: number;
    raio_m: number;
    multiplicador: number;
    livres: number;
    limite_fila?: number;
    http_status?: number;
    error?: string | null;
    motivo?: string;
  };
}

export interface NapEligibilityStages {
  streets_scanned: number;
  streets_in_radius: number;
  ceps_from_installation: number;
  ceps_from_viacep: number;
  ceps_total_unique: number;
  datastone_calls: number;
  datastone_ok: number;
  datastone_leads: number;
  candidates_after_dedup: number;
  discarded_active_clients: number;
  discarded_out_of_radius: number;
  final_opportunities: number;
  cidade_usada: string;
  // Auditoria espacial
  nap_lat?: number | null;
  nap_lng?: number | null;
  raio_usado_m?: number;
  menor_distancia_m?: number | null;
  rua_mais_proxima?: string | null;
  bairro_rua_mais_proxima?: string | null;
  top_ruas_proximas?: Array<{ nome: string; bairro: string | null; dist_m: number }>;
  discarded_samples?: Array<{
    endereco: string;
    cep: string;
    motivo: string;
    distancia_m: number | null;
    cliente_ativo: boolean;
  }>;
  ceps_by_street?: Array<{ rua: string; ceps: string[] }>;
  nearest_lead?: { endereco: string; cep: string; distancia_m: number } | null;
  // v3 — estratégia CEP × rua
  queries_datastone?: number;
  queries_with_address?: number;
  leads_before_spatial_filter?: number;
  leads_filtrados_por_rua?: number;
  // Rastreio ponta-a-ponta
  request_id?: string;
}

export interface NapEligibility {
  prefixo_nap: string;
  eligible: boolean;
  reason: string;
  has_geo: boolean;
  has_addresses: boolean;
  has_datastone: boolean;
  has_leads: boolean;
  opportunities_count: number;
  addresses_count: number;
  active_clients_count: number;
  error: string | null;
  checked_at: string;
  stages?: NapEligibilityStages;
}

export interface NapCommercialProvider {
  listNapsWithMetrics(): Promise<NapCommercialMetrics[]>;
  getNapOpportunities(args: {
    prefixo_nap: string;
    raio_m: number;
    multiplicador: number;
    ceps?: string[];
  }): Promise<NapOpportunitiesResponse>;
  listEligibility(): Promise<NapEligibility[]>;
  scanEligibility(args?: {
    prefixo_nap?: string;
    batch?: boolean;
    limit?: number;
    max_age_hours?: number;
  }): Promise<{ results: NapEligibility[]; count: number }>;
}


// ---------- Cobertura ----------
export interface CoverageProvider {
  // Devolve polígonos de cobertura (GeoJSON simplificado). v1 pode retornar [].
  listPolygons(bbox: BoundingBox): Promise<Array<{ id: string; coords: LatLng[] }>>;
}

// ---------- Leads ----------
export interface Lead {
  id: string;
  lat: number;
  lng: number;
  endereco: string;
  score: number; // 0-100
  origem?: string;
  qualificado?: boolean;
}

export interface LeadProvider {
  readonly id?: string;
  listByBBox(bbox: BoundingBox, opts?: { limit?: number; minScore?: number }): Promise<Lead[]>;
  count(bbox?: BoundingBox): Promise<{ total: number; qualificados: number }>;
  /** Opcional — providers baseados em CEP (ex.: Data Stone) implementam isto. */
  listByCeps?(ceps: string[], opts?: { bbox?: BoundingBox; minScore?: number }): Promise<{
    leads: Lead[];
    normalized: any[];
    stats: any;
  }>;
}

// ---------- Campanhas ----------
export interface Campaign {
  id: string;
  nome: string;
  status: "ativa" | "pausada" | "encerrada";
  leads_alvo: number;
  convertidos: number;
}

export interface CampaignProvider {
  listActive(): Promise<Campaign[]>;
  countByStatus(): Promise<Record<Campaign["status"], number>>;
}

// ---------- Endereço ----------
export interface AddressDetail {
  id: string;
  logradouro: string;
  numero: string;
  bairro?: string;
  cidade?: string;
  lat: number;
  lng: number;
  cobertura: boolean;
  nap_prefixo?: string | null;
  nap_distancia_m?: number | null;
  portas_livres?: number | null;
  lead_score?: number;
  cliente_k2?: boolean;
  cliente_antigo?: boolean;
  ultima_campanha?: string | null;
  moradores?: string[];
}

export interface AddressProvider {
  search(query: string): Promise<AddressDetail[]>;
  getById(id: string): Promise<AddressDetail | null>;
  reverse(latlng: LatLng): Promise<AddressDetail | null>;
}

// ---------- AI (LeadScore, sugestões) ----------
export interface AIProvider {
  scoreAddress(input: { lat: number; lng: number; endereco?: string }): Promise<number>;
}

// ---------- KPIs ----------
export interface RadarKpis {
  leads_encontrados: number;
  leads_qualificados: number;
  campanhas_ativas: number;
  conversao_pct: number;
  clientes_adquiridos: number;
}

// ---------- ERP meta ----------
export interface ERPProvider {
  id: string;
  name: string;
  supports: {
    clientes: boolean;
    naps: boolean;
    cobertura: boolean;
    campanhas: boolean;
  };
}

// ---------- Bundle ----------
export interface RadarProviders {
  tenantId: string;
  customer: CustomerProvider;
  nap: NapProvider;
  coverage: CoverageProvider;
  lead: LeadProvider;
  campaign: CampaignProvider;
  address: AddressProvider;
  ai: AIProvider;
  erp: ERPProvider;
  napCommercial: NapCommercialProvider;
}
