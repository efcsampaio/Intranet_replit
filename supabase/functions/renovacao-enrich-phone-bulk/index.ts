// renovacao-enrich-phone-bulk: enriquece telefone + CPF/CNPJ em lote
// via IXC (endpoint cliente) para contratos_renovacao sem cliente_telefone.
// Respeita guardrails IXC (throttle configurável, batch limitado).
// Modes: dry_run (apenas amostra + estimativa) | real (persiste).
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

const onlyDigits = (s: unknown) => String(s ?? "").replace(/\D/g, "");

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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

    // Auth: admin/supervisor OR cron secret (para agendamento noturno)
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const authHeader = req.headers.get("Authorization") ?? "";
    const bearer = authHeader.replace(/^Bearer\s+/i, "");
    const cronSecret = Deno.env.get("RENOVACAO_CRON_SECRET") || "";
    const cronSecretAlt = Deno.env.get("RENOV_CRON_SECRET") || "";
    const cronHeader = req.headers.get("x-cron-secret") || "";
    const isCron =
      (cronSecret && (cronHeader === cronSecret || bearer === cronSecret)) ||
      (cronSecretAlt && (cronHeader === cronSecretAlt || bearer === cronSecretAlt));

    if (!isCron) {
      const userClient = createClient(SUPABASE_URL, ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: { user } } = await userClient.auth.getUser();
      if (!user) {
        return new Response(JSON.stringify({ error: "unauthenticated" }), {
          status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", user.id);
      const allowed = (roles ?? []).some((r: any) => ["admin", "supervisor"].includes(String(r.role)));
      if (!allowed) {
        return new Response(JSON.stringify({ error: "forbidden" }), {
          status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const body = await req.json().catch(() => ({}));
    const dryRun: boolean = body?.dry_run !== false; // default true
    const limit: number = Math.min(Math.max(Number(body?.limit ?? 100), 1), 1000);
    const throttleMs: number = Math.max(Number(body?.throttle_ms ?? 250), 50);
    const planoNome: string | null = body?.plano_nome ? String(body.plano_nome) : null;
    const buckets: string[] | null = Array.isArray(body?.buckets) && body.buckets.length
      ? body.buckets.map(String) : null;

    // Seleciona alvos: sem telefone, com ixc_cliente_id, filtros opcionais
    let q = admin
      .from("contratos_renovacao")
      .select("id, ixc_cliente_id, plano_nome, bucket_vencimento, cliente_nome")
      .is("cliente_telefone", null)
      .not("ixc_cliente_id", "is", null)
      .limit(limit);
    if (planoNome) q = q.ilike("plano_nome", `%${planoNome}%`);
    if (buckets) q = q.in("bucket_vencimento", buckets);

    const { data: alvos, error: alvoErr } = await q;
    if (alvoErr) throw alvoErr;

    const total = alvos?.length ?? 0;
    if (total === 0) {
      return new Response(JSON.stringify({
        ok: true, dry_run: dryRun, total: 0, processed: 0, com_telefone: 0, com_cpf: 0, sem_registro: 0,
        estimated_seconds: 0, sample: [],
      }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Dedup por ixc_cliente_id para poupar IXC (múltiplos contratos por cliente)
    const seen = new Set<string>();
    const uniques: typeof alvos = [];
    for (const a of alvos) {
      const key = String(a.ixc_cliente_id);
      if (seen.has(key)) continue;
      seen.add(key);
      uniques.push(a);
    }

    let comTelefone = 0;
    let comCpf = 0;
    let semRegistro = 0;
    let processed = 0;
    const sample: any[] = [];

    for (const a of uniques) {
      processed++;
      const r = await ixcRequest(IXC_TOKEN, "cliente", {
        qtype: "cliente.id", query: String(a.ixc_cliente_id), oper: "=", page: "1", rp: "1",
      });
      const rec = Array.isArray(r?.registros) ? r.registros[0] : null;
      const phone = extractPhone(rec);
      const cpf = extractCpfCnpj(rec);
      if (!rec) semRegistro++;
      if (phone) comTelefone++;
      if (cpf) comCpf++;

      if (sample.length < 20) {
        sample.push({
          id: a.id, ixc_cliente_id: a.ixc_cliente_id, plano_nome: a.plano_nome,
          cliente_nome: a.cliente_nome, phone, cpf, encontrou_no_ixc: !!rec,
        });
      }

      if (!dryRun && (phone || cpf)) {
        const updates: Record<string, unknown> = {};
        if (phone) updates.cliente_telefone = phone;
        if (cpf) updates.cliente_cpf_cnpj = cpf;
        // Propaga para TODOS os contratos_renovacao do mesmo ixc_cliente_id
        await admin.from("contratos_renovacao")
          .update(updates)
          .eq("ixc_cliente_id", a.ixc_cliente_id);
      }

      if (throttleMs > 0) await sleep(throttleMs);
    }

    return new Response(JSON.stringify({
      ok: true,
      dry_run: dryRun,
      plano_nome: planoNome,
      buckets,
      total_alvos: total,
      unicos_ixc: uniques.length,
      processed,
      com_telefone: comTelefone,
      com_cpf: comCpf,
      sem_registro: semRegistro,
      cobertura_telefone_pct: uniques.length ? Math.round((comTelefone / uniques.length) * 100) : 0,
      throttle_ms: throttleMs,
      sample,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("[renovacao-enrich-phone-bulk] error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
