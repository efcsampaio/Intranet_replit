// Enriquece em lote clientes_ixc com status_internet IS NULL, buscando
// cliente_contrato no IXC via id_cliente e atualizando status_internet.
//
// POST { "limite": 200 } → processa até `limite` registros (default 200, máx 500).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const CONCURRENCY = 8;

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
  let json: any = null;
  try { json = JSON.parse(text); } catch { throw new Error(`IXC ${endpoint} non-json: ${text.slice(0, 200)}`); }
  if (!res.ok) throw new Error(`IXC ${endpoint} HTTP ${res.status}: ${JSON.stringify(json).slice(0, 200)}`);
  return json;
}

const clean = (v: unknown) => {
  const t = String(v ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return !t || t === "0" ? null : t;
};
const toDate = (v: unknown): string | null => {
  const t = clean(v); if (!t) return null;
  const d = t.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d.startsWith("0000")) return null;
  return d;
};

const pickBest = (regs: any[]) => {
  if (!regs?.length) return null;
  const score = (r: any) => {
    const st = clean(r.status_internet);
    if (st === "A") return 4;
    if (st === "FA" || st === "CM") return 3;
    if (st === "CA" || st === "D") return 2;
    if (st) return 1;
    return 0;
  };
  return [...regs].sort((a, b) => {
    const ds = score(b) - score(a);
    if (ds !== 0) return ds;
    return Number(b.id ?? 0) - Number(a.id ?? 0);
  })[0];
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const API_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN");
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  try {
    if (!API_TOKEN) throw new Error("DEVLEM1_API_TOKEN não configurado");
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const limite = Math.max(1, Math.min(Number(body.limite ?? 200), 500));

    // 1) Buscar lote
    const { data: lote, error: e1 } = await admin
      .from("clientes_ixc")
      .select("id_cliente,login_pppoe,prefixo_nap")
      .is("status_internet", null)
      .not("id_cliente", "is", null)
      .order("id_cliente", { ascending: true })
      .limit(limite);
    if (e1) throw new Error(`select: ${e1.message}`);

    const ids: number[] = (lote ?? []).map((r: any) => Number(r.id_cliente));
    const processados = ids.length;

    let atualizados = 0;
    let ainda_null = 0;

    // 2) Para cada id_cliente, busca cliente_contrato e faz update
    for (let i = 0; i < ids.length; i += CONCURRENCY) {
      const batch = ids.slice(i, i + CONCURRENCY);
      await Promise.all(batch.map(async (cid) => {
        try {
          const r = await ixcRequest(API_TOKEN, "cliente_contrato", {
            qtype: "cliente_contrato.id_cliente", query: String(cid), oper: "=",
            page: "1", rp: "50",
            sortname: "cliente_contrato.id", sortorder: "desc",
          });
          const reg = pickBest(r?.registros ?? []);
          const status_internet = reg ? clean(reg.status_internet) : null;
          const data_ativacao = reg ? toDate(reg.data_ativacao ?? reg.data_inicio ?? reg.data_inclusao) : null;
          const data_cancelamento = reg ? toDate(reg.data_cancelamento ?? reg.data_desativacao ?? reg.data_baixa) : null;
          const id_contrato = reg?.id ? Number(reg.id) : null;

          if (status_internet) {
            const patch: Record<string, unknown> = { status_internet, sync_em: new Date().toISOString() };
            if (id_contrato) patch.id_contrato = id_contrato;
            if (data_ativacao) patch.data_ativacao = data_ativacao;
            if (data_cancelamento) patch.data_cancelamento = data_cancelamento;
            const { error } = await admin.from("clientes_ixc").update(patch).eq("id_cliente", cid);
            if (!error) atualizados++;
            else ainda_null++;
          } else {
            ainda_null++;
          }
        } catch (e) {
          console.warn("enrich fail", cid, String(e).slice(0, 120));
          ainda_null++;
        }
      }));
    }

    // 3) Quantos ainda restam
    const { count: totalRestante } = await admin
      .from("clientes_ixc")
      .select("*", { count: "exact", head: true })
      .is("status_internet", null);

    return new Response(JSON.stringify({
      ok: true,
      processados,
      atualizados,
      ainda_null,
      total_null_restante: totalRestante ?? null,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[enriquecer-clientes-null] ERRO", msg);
    return new Response(JSON.stringify({ ok: false, erro: msg }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 500,
    });
  }
});
