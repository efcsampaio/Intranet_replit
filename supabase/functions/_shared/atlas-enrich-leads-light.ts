// atlas-enrich-leads-light
// Plano C+ — enriquecimento MÍNIMO de CPFs vindos do /persons/search/.
// Diferente do enrichLeads antigo (30d TTL, endereço completo), este:
//   * roda em top-N pequeno (default 50)
//   * persiste APENAS: name, street, number, postal_code, whatsapp
//   * descarta email, birthday, mother_name, cbo, benefícios, etc. (LGPD)
//   * cache 30d em datastone_person_enriched
//
// Concorrência baixa (3) + timeout curto (8s) para não estourar quota
// do endpoint /persons/{cpf}/, que atualmente responde 429/5xx em volume.
import { normCep } from "./atlas-address-normalizer.ts";

export interface EnrichedLight {
  cpf: string;
  name: string | null;
  street: string | null;
  number: string | null;
  postal_code: string | null;
  whatsapp_ddd: string | null;
  whatsapp_number: string | null;
}

export interface EnrichLightStats {
  requested: number;
  cache_hits: number;
  api_calls: number;
  api_ok: number;
  api_errors: number;
  persisted: number;
  duration_ms: number;
  first_error: string | null;
  first_error_dump?: any;
}

const CONCURRENCY = 3;
const TIMEOUT_MS = 8000;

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

/** Extrai só os campos permitidos do payload da Data Stone. */
function projectAllowedFields(cpf: string, rawPayload: any): EnrichedLight {
  // Data Stone retorna ARRAY no topo: [{cpf, addresses:[...], ...}].
  // Também aceita objeto direto ou {results:[...]} para robustez.
  const payload = Array.isArray(rawPayload) ? rawPayload[0]
    : Array.isArray(rawPayload?.results) ? rawPayload.results[0]
    : rawPayload;
  const addrs = Array.isArray(payload?.addresses) ? payload.addresses
    : Array.isArray(payload?.enderecos) ? payload.enderecos
    : payload?.address ? [payload.address] : [];
  const sortedAddrs = [...addrs].sort((x: any, y: any) => (x?.priority ?? 999) - (y?.priority ?? 999));
  const a = sortedAddrs[0] ?? {};

  const phones = Array.isArray(payload?.mobile_phones) ? payload.mobile_phones
    : Array.isArray(payload?.phones) ? payload.phones
    : Array.isArray(payload?.telefones) ? payload.telefones : [];
  const sortedPhones = [...phones].sort((x: any, y: any) => (x?.priority ?? 999) - (y?.priority ?? 999));
  const wa = sortedPhones.find((p: any) => p?.whatsapp_datetime || p?.is_whatsapp === true || p?.whatsapp === true)
    ?? sortedPhones.find((p: any) => String(p?.type ?? "").toLowerCase().includes("mob"))
    ?? sortedPhones[0]
    ?? null;

  return {
    cpf,
    name: (payload?.name ?? payload?.nome ?? null) || null,
    street: (a?.street ?? a?.logradouro ?? a?.rua ?? null) || null,
    number: (a?.number ?? a?.numero ?? null) ? String(a.number ?? a.numero) : null,
    postal_code: a?.postal_code || a?.cep ? normCep(String(a.postal_code ?? a.cep)) : null,
    whatsapp_ddd: wa?.ddd ? String(wa.ddd) : null,
    whatsapp_number: wa?.number ? String(wa.number) : (wa?.numero ? String(wa.numero) : null),
  };
}

export async function enrichLeadsLight(
  supabase: any,
  cpfs: string[],
  dsKey: string,
  dsBase: string,
  requestId: string,
  topN: number = 50,
): Promise<{ byCpf: Map<string, EnrichedLight>; stats: EnrichLightStats }> {
  const t0 = Date.now();
  const stats: EnrichLightStats = {
    requested: 0, cache_hits: 0, api_calls: 0, api_ok: 0,
    api_errors: 0, persisted: 0, duration_ms: 0, first_error: null,
  };
  const byCpf = new Map<string, EnrichedLight>();

  const uniq = Array.from(new Set(cpfs.filter((c) => c && c.length >= 11))).slice(0, topN);
  stats.requested = uniq.length;
  if (uniq.length === 0) {
    stats.duration_ms = Date.now() - t0;
    return { byCpf, stats };
  }

  // 1. Cache lookup
  const { data: cached } = await supabase
    .from("datastone_person_enriched")
    .select("cpf,name,street,number,postal_code,whatsapp_ddd,whatsapp_number,expires_at")
    .in("cpf", uniq);
  const now = Date.now();
  const cachedFresh = new Map<string, EnrichedLight>();
  for (const r of (cached as any[]) ?? []) {
    if (r?.expires_at && new Date(r.expires_at).getTime() > now) {
      cachedFresh.set(r.cpf, {
        cpf: r.cpf, name: r.name, street: r.street, number: r.number,
        postal_code: r.postal_code, whatsapp_ddd: r.whatsapp_ddd, whatsapp_number: r.whatsapp_number,
      });
    }
  }
  stats.cache_hits = cachedFresh.size;
  for (const [c, v] of cachedFresh) byCpf.set(c, v);

  const missing = uniq.filter((c) => !cachedFresh.has(c));

  // 2. API fanout para os que faltam
  let firstErrorDump: any = null;
  const fetched = await withConcurrency(missing, CONCURRENCY, async (cpf) => {
    stats.api_calls++;
    const url = `${dsBase}/persons/${encodeURIComponent(cpf)}/`;
    const method = "GET";
    const safeHeaders: Record<string, string> = {
      Authorization: `Token ***`,
      Accept: "application/json",
      "X-Request-ID": requestId,
    };
    try {
      const resp = await fetchWithTimeout(
        url,
        { method, headers: { Authorization: `Token ${dsKey}`, Accept: "application/json", "X-Request-ID": requestId } },
        TIMEOUT_MS,
      );
      if (!resp.ok) {
        stats.api_errors++;
        if (!stats.first_error) stats.first_error = `HTTP ${resp.status}`;
        if (!firstErrorDump) {
          const bodyText = await resp.text().catch(() => "");
          firstErrorDump = {
            url, method, request_headers: safeHeaders,
            response: {
              status: resp.status,
              headers: Object.fromEntries(resp.headers.entries()),
              body: bodyText.slice(0, 2000),
            },
          };
          console.error(`[enrich-light] req=${requestId} FIRST_ERROR_400_DUMP ${JSON.stringify(firstErrorDump)}`);
        }
        return null;
      }
      stats.api_ok++;
      const json = await resp.json().catch(() => ({}));
      return projectAllowedFields(cpf, json);
    } catch (e) {
      stats.api_errors++;
      if (!stats.first_error) stats.first_error = String((e as Error)?.message ?? e).slice(0, 200);
      return null;
    }
  });

  const toPersist: EnrichedLight[] = [];
  for (const e of fetched) {
    if (!e) continue;
    byCpf.set(e.cpf, e);
    toPersist.push(e);
  }

  // 3. Persist (upsert) — só campos permitidos
  if (toPersist.length > 0) {
    const nowIso = new Date().toISOString();
    const expiresIso = new Date(now + 30 * 24 * 3600 * 1000).toISOString();
    const rows = toPersist.map((e) => ({
      cpf: e.cpf,
      name: e.name,
      street: e.street,
      number: e.number,
      postal_code: e.postal_code,
      whatsapp_ddd: e.whatsapp_ddd,
      whatsapp_number: e.whatsapp_number,
      enriched_at: nowIso,
      expires_at: expiresIso,
    }));
    const { error } = await supabase
      .from("datastone_person_enriched")
      .upsert(rows, { onConflict: "cpf" });
    if (error) {
      console.error(`[enrich-light] req=${requestId} persist error:`, error);
    } else {
      stats.persisted = rows.length;
    }
  }

  stats.duration_ms = Date.now() - t0;
  if (firstErrorDump) stats.first_error_dump = firstErrorDump;
  return { byCpf, stats };
}
