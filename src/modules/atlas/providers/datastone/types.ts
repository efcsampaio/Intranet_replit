// Atlas — modelo interno de Lead normalizado a partir de fontes externas
// (Data Stone e futuros providers). Espelha o payload que a edge function
// `datastone-leads` devolve. Nenhuma fonte externa vaza para os componentes.

export interface NormalizedPerson {
  nome: string;
  telefone?: string;
  whatsapp?: string;
  email?: string;
}

export interface NormalizedLead {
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
  origem: string;
  score_confiabilidade: number;
  moradores: NormalizedPerson[];
  cliente_ativo_k2: boolean;
}
