// OccupancyQueueService — recebe leads já filtrados por cobertura e devolve
// fila top-N ordenada por score (desempate: menor distância).
export interface QueueLead {
  score: number;
  distancia_m: number | null;
  endereco?: string;
  logradouro?: string;
  numero?: string;
  bairro?: string;
  cliente_ativo_k2?: boolean;
  [k: string]: any;
}

export function buildOccupancyQueue<T extends QueueLead>(
  leads: T[],
  opts: { livres: number; multiplicador: number },
): Array<T & { posicao: number }> {
  const cap = Math.max(opts.livres * opts.multiplicador, opts.livres > 0 ? opts.multiplicador : 0);
  const filtered = leads.filter((l) => !l.cliente_ativo_k2);
  filtered.sort((a, b) =>
    (b.score - a.score) || ((a.distancia_m ?? 9e9) - (b.distancia_m ?? 9e9))
  );
  const top = cap > 0 ? filtered.slice(0, cap) : filtered;
  return top.map((l, i) => ({ ...l, posicao: i + 1 }));
}
