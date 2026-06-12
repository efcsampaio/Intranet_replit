// Helper compartilhado para resolver a instância Evolution de forma resiliente.
// Se EVOLUTION_INSTANCE estiver ausente/inválido (ex.: token de 32 chars colado
// no campo errado), faz fallback para /instance/fetchInstances e retorna a
// primeira instância com connectionStatus === "open".

let cachedInstances: { list: any[]; ts: number } | null = null;
const CACHE_TTL_MS = 60_000; // 1 min

export function evoBaseUrl(rawUrl: string): string {
  const withScheme = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
  return withScheme.replace(/\/$/, "");
}

async function fetchInstances(url: string, apiKey: string, forceRefresh = false): Promise<any[]> {
  if (!forceRefresh && cachedInstances && Date.now() - cachedInstances.ts < CACHE_TTL_MS) {
    return cachedInstances.list;
  }
  const res = await fetch(`${evoBaseUrl(url)}/instance/fetchInstances`, {
    headers: { apikey: apiKey },
  });
  if (!res.ok) throw new Error(`fetchInstances HTTP ${res.status}`);
  const list = await res.json();
  const arr = Array.isArray(list) ? list : [];
  cachedInstances = { list: arr, ts: Date.now() };
  return arr;
}

export async function resolveEvolutionInstance(opts: {
  url: string;
  apiKey: string;
  hint?: string | null; // valor do secret EVOLUTION_INSTANCE
  forceRefresh?: boolean;
}): Promise<{ instance: string; source: "secret" | "fetchInstances"; instances?: any[] }> {
  const { url, apiKey, hint, forceRefresh } = opts;
  const trimmedHint = hint?.trim() || "";

  // Sempre busca a lista real de instâncias (com cache de 1min) para validar
  const instances = await fetchInstances(url, apiKey, forceRefresh);

  // 1) Se o hint bate com uma instância real, usa ele
  if (trimmedHint) {
    const match = instances.find((i: any) => i?.name === trimmedHint);
    if (match) return { instance: trimmedHint, source: "secret", instances };
  }

  // 2) Fallback: primeira instância "open" (ou qualquer uma)
  const open = instances.find((i: any) => i?.connectionStatus === "open");
  const chosen = open ?? instances[0];
  if (!chosen?.name) throw new Error("Nenhuma instância Evolution encontrada");
  return { instance: chosen.name, source: "fetchInstances", instances };
}

// KILL SWITCH GLOBAL — Evolution+Meta instáveis (12/06/2026). Bloqueia envios
// até 17:00 UTC (14:00 BRT). Após esse horário volta automático sem deploy.
const EVO_GLOBAL_MUTED_UNTIL = Date.parse("2026-06-12T17:00:00Z");

export async function sendEvolutionText(opts: {
  url: string;
  apiKey: string;
  instance: string;
  phone: string;
  text: string;
}): Promise<{ ok: boolean; status: number; response: any }> {
  if (Date.now() < EVO_GLOBAL_MUTED_UNTIL) {
    console.warn("[evolution] GLOBAL MUTE até", new Date(EVO_GLOBAL_MUTED_UNTIL).toISOString(), "phone=", opts.phone);
    return {
      ok: false,
      status: 0,
      response: { muted: true, muted_until: new Date(EVO_GLOBAL_MUTED_UNTIL).toISOString(), reason: "evolution_globally_muted" },
    };
  }
  const base = evoBaseUrl(opts.url);
  const res = await fetch(`${base}/message/sendText/${opts.instance}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: opts.apiKey },
    body: JSON.stringify({ number: opts.phone, text: opts.text }),
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, response: json };
}
