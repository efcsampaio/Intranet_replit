// atlas-datastone-query
// Pipe puro: monta o array de queries {cep, address, uf} para a Data Stone
// a partir das ruas descobertas + CEPs. Aplica cap MAX_QUERIES e dedup.
import { stripStreetType } from "./atlas-address-normalizer.ts";

const MAX_QUERIES = 50;

export interface DsQuery {
  cep: string;
  address: string;
  uf: string;
}

export function buildDataStoneQueries(
  streets: Array<{ nome: string }>,
  cepsAll: string[],
  cepsByStreet: Array<{ rua: string; ceps: string[] }>,
  uf: string,
): DsQuery[] {
  const queries: DsQuery[] = [];
  const seen = new Set<string>();
  const streetCepMap = new Map<string, string[]>();
  for (const s of cepsByStreet) streetCepMap.set(s.rua, s.ceps);

  // Prioridade: rua × CEPs específicos daquela rua
  outer: for (const s of streets) {
    const addr = stripStreetType(s.nome);
    const cepsRua = streetCepMap.get(s.nome) ?? [];
    for (const cep of cepsRua) {
      const key = `${cep}|${addr}`;
      if (seen.has(key)) continue;
      seen.add(key);
      queries.push({ cep, address: addr, uf });
      if (queries.length >= MAX_QUERIES) break outer;
    }
  }

  // Complementa com CEPs sem address (fallback CEP puro)
  if (queries.length < MAX_QUERIES) {
    for (const cep of cepsAll) {
      const key = `${cep}|`;
      if (seen.has(key)) continue;
      const hasWithAddr = [...seen].some((k) => k.startsWith(`${cep}|`) && k !== key);
      if (hasWithAddr) continue;
      seen.add(key);
      queries.push({ cep, address: "", uf });
      if (queries.length >= MAX_QUERIES) break;
    }
  }

  return queries;
}

export { MAX_QUERIES };
