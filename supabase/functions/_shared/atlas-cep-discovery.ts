// atlas-cep-discovery
// Pipe: dado um conjunto de ruas + prefixo NAP, descobre CEPs relevantes.
// Fontes: installation_contacts (rápido, cliente próprio) + ViaCEP (por rua).
import { normCep } from "./atlas-address-normalizer.ts";

const MAX_CEPS = 40;
const MAX_VIACEP_PER_STREET = 25;
const VIACEP_TIMEOUT_MS = 6000;

async function fetchWithTimeout(url: string, opts: RequestInit, ms: number) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ctrl.signal }); }
  finally { clearTimeout(t); }
}

async function withConcurrency<T, R>(items: T[], limit: number, worker: (i: T) => Promise<R>) {
  const results: R[] = new Array(items.length);
  let idx = 0;
  const runners = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
    while (true) {
      const i = idx++;
      if (i >= items.length) return;
      results[i] = await worker(items[i]);
    }
  });
  await Promise.all(runners);
  return results;
}

async function viacepCepsForStreet(uf: string, cidade: string, rua: string): Promise<string[]> {
  const ruaClean = rua.replace(/^(Rua|Avenida|Av\.?|Travessa|Alameda|Estrada|Praça|Rodovia)\s+/i, "").trim();
  if (ruaClean.length < 3) return [];
  const url = `https://viacep.com.br/ws/${encodeURIComponent(uf)}/${encodeURIComponent(cidade)}/${encodeURIComponent(ruaClean)}/json/`;
  try {
    const resp = await fetchWithTimeout(url, { headers: { Accept: "application/json" } }, VIACEP_TIMEOUT_MS);
    if (!resp.ok) return [];
    const json = await resp.json().catch(() => []);
    if (!Array.isArray(json)) return [];
    return [...new Set(json.map((r: any) => normCep(r?.cep)).filter((c) => c.length === 8 && c !== "00000000"))]
      .slice(0, MAX_VIACEP_PER_STREET);
  } catch { return []; }
}

export interface CepDiscoveryResult {
  ceps_all: string[];               // deduplicado, cap MAX_CEPS
  ceps_from_installation: number;
  ceps_from_viacep: number;
  ceps_by_street: Array<{ rua: string; ceps: string[] }>;
}

export async function discoverCepsPerStreet(
  client: any,
  prefixoNap: string,
  streets: Array<{ nome: string }>,
  uf: string,
  cidade: string,
): Promise<CepDiscoveryResult> {
  const cepSet = new Set<string>();

  // installation_contacts (rápido)
  const { data: ic } = await client
    .from("installation_contacts").select("cep")
    .eq("prefixo_nap", prefixoNap).not("cep", "is", null).limit(50);
  for (const r of (ic as any[]) ?? []) {
    const c = normCep(r.cep);
    if (c.length === 8 && c !== "00000000") cepSet.add(c);
  }
  const cepsInstall = cepSet.size;

  // ViaCEP por rua
  const viaCeps = await withConcurrency(streets, 4, (s) => viacepCepsForStreet(uf, cidade, s.nome));
  const ceps_by_street: Array<{ rua: string; ceps: string[] }> = [];
  let vcCount = 0;
  for (let i = 0; i < viaCeps.length; i++) {
    const arr = viaCeps[i];
    const rua = streets[i]?.nome ?? "";
    if (arr.length > 0) ceps_by_street.push({ rua, ceps: arr });
    for (const c of arr) { if (!cepSet.has(c)) { cepSet.add(c); vcCount++; } }
  }

  return {
    ceps_all: Array.from(cepSet).slice(0, MAX_CEPS),
    ceps_from_installation: cepsInstall,
    ceps_from_viacep: vcCount,
    ceps_by_street,
  };
}
