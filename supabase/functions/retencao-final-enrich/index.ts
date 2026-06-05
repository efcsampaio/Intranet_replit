// retencao-final-enrich: enriquece registros pending_enrichment.
// 1) Os que já têm ixc_client_id: busca telefone via API IXC.
// 2) Os que NÃO têm ixc_client_id (cliente_nao_encontrado_no_ixc):
//    consulta IXC por razão (qtype: cliente.razao, oper: =) e, em fallback,
//    com oper: L (LIKE). Se achar um único candidato bom, vincula id e telefone.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";

async function ixcRequest(apiToken: string, endpoint: string, payload: Record<string, unknown>): Promise<any> {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(apiToken)}`,
    ixcsoft: "listar",
  };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) {
    params.append(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  const res = await fetch(`${IXC_BASE_URL}/${endpoint}`, { method: "POST", headers, body: params.toString() });
  try { return JSON.parse(await res.text()); } catch { return null; }
}

function onlyDigits(s?: string | null): string {
  return (s || "").toString().replace(/\D/g, "");
}

function normalizeName(n: string): string {
  return (n || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toUpperCase().replace(/\s+/g, " ").trim();
}

function extractPhone(rec: any): string | null {
  if (!rec) return null;
  const p = onlyDigits(rec.telefone_celular) || onlyDigits(rec.whatsapp) || onlyDigits(rec.fone) || onlyDigits(rec.telefone_primario);
  return p && p.length >= 10 ? p : null;
}

async function fetchById(token: string, clientId: string): Promise<any | null> {
  try {
    const r = await ixcRequest(token, "cliente", {
      qtype: "cliente.id", query: String(clientId), oper: "=", page: "1", rp: "1",
    });
    return Array.isArray(r?.registros) ? r.registros[0] : null;
  } catch { return null; }
}

async function fetchByName(token: string, name: string): Promise<any[]> {
  try {
    // 1ª tentativa: igualdade exata
    let r = await ixcRequest(token, "cliente", {
      qtype: "cliente.razao", query: name, oper: "=", page: "1", rp: "20",
    });
    let regs = Array.isArray(r?.registros) ? r.registros : [];
    if (regs.length) return regs;
    // 2ª tentativa: LIKE
    r = await ixcRequest(token, "cliente", {
      qtype: "cliente.razao", query: name, oper: "L", page: "1", rp: "20",
    });
    return Array.isArray(r?.registros) ? r.registros : [];
  } catch { return []; }
}

function pickBest(name: string, recs: any[]): any | null {
  if (!recs.length) return null;
  const target = normalizeName(name);
  // Match exato normalizado primeiro
  const exact = recs.find((r) => normalizeName(r.razao) === target);
  if (exact) return exact;
  if (recs.length === 1) return recs[0];
  // Score por sobreposição de tokens
  const tA = new Set(target.split(" "));
  let best: any = null; let bestScore = 0;
  for (const r of recs) {
    const tB = normalizeName(r.razao).split(" ");
    const hits = tB.filter((t) => tA.has(t)).length;
    const score = tB.length ? hits / tB.length : 0;
    if (score > bestScore) { bestScore = score; best = r; }
  }
  return bestScore >= 0.6 ? best : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || "";

    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) return new Response(JSON.stringify({ error: "unauthenticated" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", user.id);
    const allowed = (roles ?? []).some((r: any) => ["admin", "cobranca"].includes(String(r.role)));
    if (!allowed) return new Response(JSON.stringify({ error: "forbidden" }), { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    if (!IXC_TOKEN) {
      return new Response(JSON.stringify({ error: "ixc_token_missing" }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const body = await req.json().catch(() => ({}));
    const limit: number = Math.min(Number(body?.limit ?? 500), 2000);

    let updatedReady = 0;
    let stillPending = 0;
    let resolvedByName = 0;
    let nameNotFound = 0;
    const CONCURRENCY = 5;

    // ===== Fase A: registros COM ixc_client_id e sem telefone =====
    const { data: withId } = await admin
      .from("retencao_final_alvo")
      .select("id, ixc_client_id, client_name")
      .eq("status", "pending_enrichment")
      .not("ixc_client_id", "is", null)
      .is("phone", null)
      .limit(limit);

    const listA = withId ?? [];
    for (let i = 0; i < listA.length; i += CONCURRENCY) {
      const slice = listA.slice(i, i + CONCURRENCY);
      const results = await Promise.all(slice.map(async (row: any) => {
        const rec = await fetchById(IXC_TOKEN, String(row.ixc_client_id));
        return { id: row.id, phone: extractPhone(rec) };
      }));
      for (const { id, phone } of results) {
        if (phone) {
          await admin.from("retencao_final_alvo").update({
            phone, status: "ready",
            scheduled_send_at: new Date().toISOString(),
            enrichment_error: null,
          }).eq("id", id);
          updatedReady += 1;
        } else {
          await admin.from("retencao_final_alvo").update({
            enrichment_error: "telefone_nao_encontrado_no_ixc",
          }).eq("id", id);
          stillPending += 1;
        }
      }
    }

    // ===== Fase B: registros SEM ixc_client_id (não bateram no cache) =====
    const remaining = Math.max(0, limit - listA.length);
    if (remaining > 0) {
      const { data: noId } = await admin
        .from("retencao_final_alvo")
        .select("id, client_name")
        .eq("status", "pending_enrichment")
        .is("ixc_client_id", null)
        .limit(remaining);

      const listB = noId ?? [];
      for (let i = 0; i < listB.length; i += CONCURRENCY) {
        const slice = listB.slice(i, i + CONCURRENCY);
        const results = await Promise.all(slice.map(async (row: any) => {
          const recs = await fetchByName(IXC_TOKEN, row.client_name);
          const best = pickBest(row.client_name, recs);
          return { id: row.id, best };
        }));
        for (const { id, best } of results) {
          if (!best) {
            await admin.from("retencao_final_alvo").update({
              enrichment_error: "cliente_nao_encontrado_no_ixc",
            }).eq("id", id);
            nameNotFound += 1;
            continue;
          }
          const phone = extractPhone(best);
          const upd: Record<string, unknown> = {
            ixc_client_id: String(best.id),
            enrichment_error: phone ? null : "telefone_nao_encontrado_no_ixc",
          };
          if (phone) {
            upd.phone = phone;
            upd.status = "ready";
            upd.scheduled_send_at = new Date().toISOString();
            updatedReady += 1;
          } else {
            stillPending += 1;
          }
          await admin.from("retencao_final_alvo").update(upd).eq("id", id);
          resolvedByName += 1;
        }
      }
    }

    return new Response(JSON.stringify({
      ok: true,
      ready: updatedReady,
      still_pending: stillPending,
      resolved_by_name: resolvedByName,
      name_not_found: nameNotFound,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
