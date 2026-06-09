// renovacao-enrich-phone: busca telefone de um contrato específico via IXC API
// (endpoint cliente, id=id_cliente). Persiste em contratos_renovacao.cliente_telefone.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";

async function ixcRequest(apiToken: string, endpoint: string, payload: Record<string, unknown>) {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(apiToken)}`,
    ixcsoft: "listar",
  };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) params.append(k, String(v));
  const res = await fetch(`${IXC_BASE_URL}/${endpoint}`, { method: "POST", headers, body: params.toString() });
  const text = await res.text();
  try { return JSON.parse(text); } catch { return null; }
}

function onlyDigits(s: unknown): string {
  return String(s ?? "").replace(/\D/g, "");
}

function extractPhone(rec: any): string | null {
  if (!rec) return null;
  const p = onlyDigits(rec.telefone_celular) || onlyDigits(rec.whatsapp) || onlyDigits(rec.fone) || onlyDigits(rec.telefone_primario);
  return p && p.length >= 10 ? p : null;
}

function extractCpfCnpj(rec: any): string | null {
  if (!rec) return null;
  const v = onlyDigits(rec.cnpj_cpf) || onlyDigits(rec.cpf) || onlyDigits(rec.cnpj);
  return v || null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || "";

    if (!IXC_TOKEN) {
      return new Response(JSON.stringify({ error: "ixc_token_missing" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "unauthenticated" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", user.id);
    const allowed = (roles ?? []).some((r: any) => ["admin", "cobranca", "comercial", "supervisor"].includes(String(r.role)));
    if (!allowed) {
      return new Response(JSON.stringify({ error: "forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const renovacaoId = String(body?.renovacao_id ?? "").trim();
    if (!renovacaoId) {
      return new Response(JSON.stringify({ error: "missing_renovacao_id" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: row, error: rowErr } = await admin
      .from("contratos_renovacao")
      .select("id, ixc_cliente_id, cliente_telefone, cliente_cpf_cnpj")
      .eq("id", renovacaoId)
      .maybeSingle();
    if (rowErr || !row) {
      return new Response(JSON.stringify({ error: "not_found" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!row.ixc_cliente_id) {
      return new Response(JSON.stringify({ error: "no_ixc_cliente_id" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const r = await ixcRequest(IXC_TOKEN, "cliente", {
      qtype: "cliente.id", query: String(row.ixc_cliente_id), oper: "=", page: "1", rp: "1",
    });
    const rec = Array.isArray(r?.registros) ? r.registros[0] : null;
    const phone = extractPhone(rec);
    const cpfCnpj = extractCpfCnpj(rec);

    const updates: Record<string, unknown> = {};
    if (phone) updates.cliente_telefone = phone;
    if (cpfCnpj) updates.cliente_cpf_cnpj = cpfCnpj;

    if (Object.keys(updates).length > 0) {
      await admin.from("contratos_renovacao").update(updates).eq("id", renovacaoId);
    }

    return new Response(JSON.stringify({
      ok: true,
      phone: phone ?? null,
      cpf_cnpj: cpfCnpj ?? null,
      found_in_ixc: !!rec,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("[renovacao-enrich-phone] error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
