// AddressDeduplicator — agrupa NormalizedLead por address_key.
// A unidade principal é o endereço. Complemento (Casa/Apto 11/Apto 12)
// gera unidades separadas porque entra na key.
import { AddressNormalizer } from "./AddressNormalizer";
import type { NormalizedLead, NormalizedPerson } from "./types";

export const AddressDeduplicator = {
  merge(leads: NormalizedLead[]): NormalizedLead[] {
    const byKey = new Map<string, NormalizedLead>();
    for (const l of leads) {
      const k = l.address_key || AddressNormalizer.key(l);
      const existing = byKey.get(k);
      if (!existing) {
        byKey.set(k, { ...l, address_key: k, moradores: [...l.moradores] });
        continue;
      }
      const seen = new Set(existing.moradores.map(personSignature));
      for (const m of l.moradores) {
        const sig = personSignature(m);
        if (m.nome && !seen.has(sig)) {
          existing.moradores.push(m);
          seen.add(sig);
        }
      }
      existing.score_confiabilidade = Math.max(existing.score_confiabilidade, l.score_confiabilidade);
      existing.cliente_ativo_k2 = existing.cliente_ativo_k2 || l.cliente_ativo_k2;
    }
    return [...byKey.values()];
  },
};

function personSignature(p: NormalizedPerson): string {
  return `${p.nome}|${p.telefone ?? ""}`;
}
