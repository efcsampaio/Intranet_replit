// retencao-final-enrich: percorre registros pending_enrichment com ixc_client_id
// e busca telefone no IXC via API. Marca como "ready" quando encontra.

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

async function fetchPhone(token: string, clientId: string): Promise<string | null> {
  try {
    const r = await ixcRequest(token, "cliente", {
      qtype: "cliente.id", query: String(clientId), oper: "=", page: "1", rp: "1",
    });
    const rec = Array.isArray(r?.registros) ? r.registros[0] : null;
    if (!rec) return null;
    const p = onlyDigits(rec.telefone_celular) || onlyDigits(rec.whatsapp) || onlyDigits(rec.telefone_primario) || onlyDigits(rec.fone);
    return p && p.length >= 10 ? p : null;
  } catch { return null; }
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

    // Busca pendentes com ixc_client_id
    const { data: pending, error: selErr } = await admin
      .from("retencao_final_alvo")
      .select("id, ixc_client_id")
      .eq("status", "pending_enrichment")
      .not("ixc_client_id", "is", null)
      .is("phone", null)
      .limit(limit);
    if (selErr) throw selErr;

    let updatedReady = 0;
    let stillPending = 0;
    const CONCURRENCY = 6;
    const list = pending ?? [];

    for (let i = 0; i < list.length; i += CONCURRENCY) {
      const slice = list.slice(i, i + CONCURRENCY);
      const results = await Promise.all(slice.map(async (row: any) => {
        const phone = await fetchPhone(IXC_TOKEN, String(row.ixc_client_id));
        return { id: row.id, phone };
      }));
      for (const { id, phone } of results) {
        if (phone) {
          await admin.from("retencao_final_alvo").update({
            phone,
            status: "ready",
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

    return new Response(JSON.stringify({
      ok: true, scanned: list.length, ready: updatedReady, still_pending: stillPending,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
