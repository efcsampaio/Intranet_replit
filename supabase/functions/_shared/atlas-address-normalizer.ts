// atlas-address-normalizer (edge)
// Fonte única de normalização de endereço para o pipeline Atlas.
// O frontend mantém uma cópia idêntica em src/shared/atlas/address-normalizer.ts
// — as duas versões DEVEM permanecer sincronizadas. Se divergirem, o dedup
// visualmente falha (address_keys distintos para o mesmo endereço) e o
// teste unitário em src/modules/atlas/**/__tests__/AddressNormalizer.test.ts
// deve pegar cedo.

export function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function normStr(s: unknown): string {
  return stripAccents(String(s ?? "").trim().toUpperCase()).replace(/\s+/g, " ");
}

export function normCep(s: unknown): string {
  return String(s ?? "").replace(/\D+/g, "").padStart(8, "0").slice(-8);
}

export function normNumero(s: unknown): string {
  const raw = String(s ?? "").trim().toUpperCase();
  if (!raw || raw === "SN" || raw === "S/N") return "SN";
  return raw.replace(/\s+/g, "");
}

export function normComplemento(s: unknown): string {
  return normStr(s).replace(/[.,;]/g, "");
}

// Remove prefixo de tipo de logradouro (Rua/Av/etc). Usado para casar com
// o parâmetro `address` da Data Stone, que espera nome puro.
export function stripStreetType(rua: string): string {
  return normStr(rua)
    .replace(/^(RUA|AVENIDA|AV\.?|TRAVESSA|ALAMEDA|ESTRADA|PRA[CÇ]A|RODOVIA)\s+/i, "")
    .trim();
}

export interface AddressParts {
  cep?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
}

export function addressKey(a: AddressParts): string {
  return [
    normCep(a.cep),
    normStr(a.logradouro),
    normNumero(a.numero),
    normComplemento(a.complemento),
  ].join("|");
}

export interface LeadLike {
  address_key?: string;
  cep?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  moradores?: Array<{ nome?: string; telefone?: string }>;
  score_confiabilidade?: number;
  [k: string]: any;
}

export function deduplicateByAddressKey<T extends LeadLike>(leads: T[]): T[] {
  const byKey = new Map<string, T>();
  for (const l of leads) {
    const key = l.address_key || addressKey(l);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { ...l, moradores: [...(l.moradores ?? [])] } as T);
      continue;
    }
    const seen = new Set((existing.moradores ?? []).map((m) => `${m.nome}|${m.telefone ?? ""}`));
    for (const m of l.moradores ?? []) {
      const k = `${m.nome}|${m.telefone ?? ""}`;
      if (!seen.has(k) && m.nome) {
        existing.moradores!.push(m);
        seen.add(k);
      }
    }
    existing.score_confiabilidade = Math.max(
      existing.score_confiabilidade ?? 0,
      l.score_confiabilidade ?? 0,
    );
  }
  return [...byKey.values()];
}
