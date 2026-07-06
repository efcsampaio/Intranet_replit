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
    normalized: unknown[];
    stats: Record<string, unknown>;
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
}
