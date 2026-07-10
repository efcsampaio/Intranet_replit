// Shared Kommo API client (v4). Uses long-lived Integration token.
const TOKEN = Deno.env.get("KOMMO_ACCESS_TOKEN") ?? "";
const RAW_SUB = Deno.env.get("KOMMO_SUBDOMAIN") ?? "k2network";
// Aceita "k2network", "k2network.kommo.com" ou "https://k2network.kommo.com/"
const SUBDOMAIN = RAW_SUB
  .replace(/^https?:\/\//, "")
  .replace(/\/.*$/, "")
  .replace(/\.kommo\.com$/i, "")
  .trim();
const BASE = `https://${SUBDOMAIN}.kommo.com/api/v4`;

export interface KommoLead {
  id: number;
  name: string | null;
  price: number | null;
  pipeline_id: number;
  status_id: number;
  responsible_user_id: number | null;
  created_at: number | null;
  updated_at: number | null;
  closed_at: number | null;
  is_deleted?: boolean;
  _embedded?: {
    contacts?: Array<{ id: number; is_main?: boolean }>;
    tags?: Array<{ id: number; name: string }>;
  };
}

export interface KommoContact {
  id: number;
  name: string | null;
  first_name: string | null;
  last_name: string | null;
  responsible_user_id: number | null;
  custom_fields_values?: Array<{
    field_code?: string;
    field_name?: string;
    values: Array<{ value: string; enum_code?: string }>;
  }>;
  _embedded?: {
    leads?: Array<{ id: number }>;
  };
}

export function kommoConfigured(): boolean {
  return !!TOKEN && !!SUBDOMAIN;
}

async function kommoFetch<T>(path: string, params?: Record<string, string | number>): Promise<T> {
  if (!TOKEN) throw new Error("KOMMO_ACCESS_TOKEN missing");
  const url = new URL(`${BASE}${path}`);
  if (params) {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  }
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Kommo ${res.status} on ${path}: ${body.slice(0, 500)}`);
  }
  if (res.status === 204) return {} as T;
  return (await res.json()) as T;
}

export async function listLeadsUpdatedSince(sinceUnix: number, page = 1, limit = 250) {
  return kommoFetch<{
    _embedded?: { leads: KommoLead[] };
    _links?: Record<string, { href: string }>;
  }>("/leads", {
    "filter[updated_at][from]": sinceUnix,
    with: "contacts",
    page,
    limit,
    order: "updated_at",
  });
}

export async function getContactsByIds(ids: number[]) {
  if (ids.length === 0) return { _embedded: { contacts: [] as KommoContact[] } };
  // Kommo accepts filter[id][]=1&filter[id][]=2 → build manually
  const url = new URL(`${BASE}/contacts`);
  ids.forEach((id) => url.searchParams.append("filter[id][]", String(id)));
  url.searchParams.set("limit", "250");
  url.searchParams.set("with", "leads");
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Kommo contacts ${res.status}: ${body.slice(0, 500)}`);
  }
  return res.json() as Promise<{ _embedded?: { contacts: KommoContact[] } }>;
}

/** Best-effort channel detection from lead tags. */
export function deriveChannel(lead: KommoLead): string | null {
  const tags = lead._embedded?.tags?.map((t) => t.name.toLowerCase()) ?? [];
  const hay = tags.join(" ");
  if (hay.includes("whatsapp") || hay.includes("wpp")) return "whatsapp";
  if (hay.includes("instagram") || hay.includes("insta") || hay.includes("ig")) return "instagram";
  if (hay.includes("facebook") || hay.includes("fb") || hay.includes("messenger")) return "facebook";
  return null;
}

/** Detecta canal a partir dos custom fields do contato (Origem/Mídia/Campanha/Anúncio). */
export function deriveChannelFromContact(contact: KommoContact): string | null {
  const cf = contact.custom_fields_values ?? [];
  const parts: string[] = [];
  for (const f of cf) {
    if (/origem|m[ií]dia|campanha|an[úu]ncio|source/i.test(f.field_name ?? "")) {
      const v = f.values?.[0]?.value;
      if (v) parts.push(String(v).toLowerCase());
    }
  }
  const hay = parts.join(" ");
  if (/instagram|\binsta\b|\big\b/.test(hay)) return "instagram";
  if (/facebook|messenger|\bfb\b/.test(hay)) return "facebook";
  if (/whatsapp|\bwpp\b|\bwa\b/.test(hay)) return "whatsapp";
  return null;
}

/** Extract first phone value (E.164 without +) from Kommo custom fields. */
export function extractPhone(contact: KommoContact): { raw: string | null; e164: string | null } {
  const cf = contact.custom_fields_values ?? [];
  for (const f of cf) {
    if (f.field_code === "PHONE" || /phone|telefone|whats/i.test(f.field_name ?? "")) {
      const v = f.values?.[0]?.value;
      if (v) {
        const digits = v.replace(/\D+/g, "");
        return { raw: v, e164: digits.length >= 10 ? digits : null };
      }
    }
  }
  return { raw: null, e164: null };
}

export function extractEmail(contact: KommoContact): string | null {
  const cf = contact.custom_fields_values ?? [];
  for (const f of cf) {
    if (f.field_code === "EMAIL" || /email|e-mail/i.test(f.field_name ?? "")) {
      return f.values?.[0]?.value ?? null;
    }
  }
  return null;
}
