// atlas-enrich-leads
// Pipe: dado um conjunto de CPFs, retorna endereço (street, number,
// neighborhood, postal_code, priority) por CPF, usando cache local
// `datastone_person_cache` (TTL 30d, definido na coluna expires_at).
//
// LGPD: persiste APENAS campos de endereço. Descarta emails, birthday,
// bolsa_familia, mother_name, phones e demais atributos sensíveis.
//
// Concorrência: 10 chamadas paralelas para respeitar rate-limit da DS.

export interface EnrichedAddress {
  cpf: string;
  street: string | null;
  number: string | null;
  neighborhood: string | null;
  postal_code: string | null;
  priority: number | null;
}

export interface EnrichStats {
  requested: number;
  cache_hits: number;
  cache_misses: number;
  ds_calls: number;
  ds_ok: number;
  ds_errors: number;
  persisted: number;
  duration_ms: number;
}

const ENRICH_CONCURRENCY = 3;
const ENRICH_TIMEOUT_MS = 8000;
const ENRICH_MAX_CPFS = 150; // teto por NAP para não estourar rate-limit DS
const RETRY_STATUSES = new Set([429, 502, 503, 504]);
const RETRY_WAIT_MS = 2500;

async function fetchWithTimeout(url: string, opts: RequestInit, ms: number) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ctrl.signal }); }
  finally { clearTimeout(t); }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function pickBestAddress(addresses: any[]): any | null {
  if (!Array.isArray(addresses) || addresses.length === 0) return null;
  // Data Stone devolve `priority` (1 = principal). Ordenamos crescente.
  const sorted = [...addresses].sort((a, b) => {
    const pa = a?.priority ?? 999;
    const pb = b?.priority ?? 999;
    return pa - pb;
  });
  return sorted[0];
}

async function enrichOne(
  cpf: string,
  dsKey: string,
  dsBase: string,
  requestId: string,
): Promise<{ ok: boolean; row: EnrichedAddress | null; error?: string }> {
  const url = `${dsBase}/persons/${encodeURIComponent(cpf)}/`;
  const headers = { Authorization: `Token ${dsKey}`, Accept: "application/json", "X-Request-ID": requestId };
  let resp: Response | null = null;
  try {
    resp = await fetchWithTimeout(url, { headers }, ENRICH_TIMEOUT_MS);
    if (!resp.ok && RETRY_STATUSES.has(resp.status)) {
      await sleep(RETRY_WAIT_MS);
      resp = await fetchWithTimeout(url, { headers }, ENRICH_TIMEOUT_MS);
    }
    if (!resp.ok) return { ok: false, row: null, error: `HTTP ${resp.status}` };
    const json = await resp.json().catch(() => ({}));
    // Data Stone devolve ARRAY no topo: [{cpf, addresses:[...], ...}].
    // Também aceitamos objeto direto ou {results:[...]} para robustez.
    const record = Array.isArray(json) ? json[0]
      : Array.isArray((json as any)?.results) ? (json as any).results[0]
      : json;
    const addresses = Array.isArray(record?.addresses) ? record.addresses
      : Array.isArray(record?.enderecos) ? record.enderecos : [];
    const best = pickBestAddress(addresses);
    if (!best) {
      // Cacheia CPF sem endereço para não re-chamar por 30d.
      return {
        ok: true,
        row: { cpf, street: null, number: null, neighborhood: null, postal_code: null, priority: null },
      };
    }
    return {
      ok: true,
      row: {
        cpf,
        street: String(best?.street ?? best?.logradouro ?? "").trim() || null,
        number: String(best?.number ?? best?.numero ?? "").trim() || null,
        neighborhood: String(best?.neighborhood ?? best?.bairro ?? best?.district ?? "").trim() || null,
        postal_code: String(best?.postal_code ?? best?.zip_code ?? best?.cep ?? "").replace(/\D+/g, "") || null,
        priority: best?.priority != null ? Number(best.priority) : null,
      },
    };
  } catch (e) {
    return { ok: false, row: null, error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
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

export async function enrichLeads(
  admin: any,
  cpfs: string[],
  dsKey: string,
  dsBase: string,
  requestId: string,
): Promise<{ byCpf: Map<string, EnrichedAddress>; stats: EnrichStats }> {
  const started = performance.now();
  const uniq = Array.from(new Set(cpfs.map((c) => String(c ?? "").replace(/\D+/g, "")).filter((c) => c.length >= 11)));
  const stats: EnrichStats = {
    requested: uniq.length,
    cache_hits: 0, cache_misses: 0,
    ds_calls: 0, ds_ok: 0, ds_errors: 0, persisted: 0,
    duration_ms: 0,
  };
  const byCpf = new Map<string, EnrichedAddress>();
  if (uniq.length === 0) {
    stats.duration_ms = Math.round(performance.now() - started);
    return { byCpf, stats };
  }

  // 1) Lookup cache (batch em blocos de 500)
  const cachedCpfs = new Set<string>();
  for (let i = 0; i < uniq.length; i += 500) {
    const slice = uniq.slice(i, i + 500);
    const { data } = await admin
      .from("datastone_person_cache")
      .select("cpf, street, number, neighborhood, postal_code, priority, expires_at")
      .in("cpf", slice)
      .gt("expires_at", new Date().toISOString());
    for (const r of (data as any[]) ?? []) {
      cachedCpfs.add(r.cpf);
      byCpf.set(r.cpf, {
        cpf: r.cpf, street: r.street, number: r.number,
        neighborhood: r.neighborhood, postal_code: r.postal_code, priority: r.priority,
      });
    }
  }
  stats.cache_hits = cachedCpfs.size;

  // 2) Misses → chamar DS (limitado a ENRICH_MAX_CPFS por chamada para
  //    respeitar rate-limit da Data Stone; restante fica para próxima rodada).
  const missesAll = uniq.filter((c) => !cachedCpfs.has(c));
  const misses = missesAll.slice(0, ENRICH_MAX_CPFS);
  stats.cache_misses = missesAll.length;

  let sampleErrLogged = 0;
  const results = await withConcurrency(misses, ENRICH_CONCURRENCY, async (cpf) => {
    stats.ds_calls++;
    const r = await enrichOne(cpf, dsKey, dsBase, requestId);
    if (r.ok) stats.ds_ok++;
    else {
      stats.ds_errors++;
      if (sampleErrLogged < 3) {
        sampleErrLogged++;
        console.warn(`[atlas-enrich-leads] req=${requestId} cpf=${cpf} err=${r.error}`);
      }
    }
    return r;
  });

  const toPersist: EnrichedAddress[] = [];
  for (const r of results) {
    if (r.row) {
      byCpf.set(r.row.cpf, r.row);
      toPersist.push(r.row);
    }
  }

  // 3) Persistir em cache (upsert em blocos de 500)
  if (toPersist.length > 0) {
    const expiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
    const rows = toPersist.map((r) => ({ ...r, cached_at: new Date().toISOString(), expires_at: expiresAt }));
    for (let i = 0; i < rows.length; i += 500) {
      const slice = rows.slice(i, i + 500);
      const { error } = await admin.from("datastone_person_cache").upsert(slice, { onConflict: "cpf" });
      if (!error) stats.persisted += slice.length;
      else console.error(`[atlas-enrich-leads] req=${requestId} upsert erro:`, error);
    }
  }

  stats.duration_ms = Math.round(performance.now() - started);
  return { byCpf, stats };
}
