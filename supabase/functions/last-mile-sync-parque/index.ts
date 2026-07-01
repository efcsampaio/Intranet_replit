// last-mile-sync-parque — sincroniza o parque de equipamentos em comodato (status_comodato='E')
// e o catálogo de modelos a partir do IXC (endpoint cliente_contrato_comodato).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";

function classificarCategoria(desc: string): string {
  const d = (desc || "").toUpperCase();
  if (/\bONT\b|\bONU\b/.test(d)) return "ONT";
  if (/ROTEADOR|WIFI|WI-FI|MESH|ROUTER/.test(d)) return "ROTEADOR";
  if (/SWITCH/.test(d)) return "SWITCH";
  if (/AP\b|ACCESS POINT/.test(d)) return "AP";
  if (/STB|SET-?TOP|DECODER/.test(d)) return "STB";
  return "OUTRO";
}

function extrairFabricante(desc: string): string | null {
  const d = (desc || "").toUpperCase();
  const marcas = ["DATACOM", "HUAWEI", "ZTE", "NOKIA", "TP-LINK", "TPLINK", "INTELBRAS", "PARKS", "MIKROTIK", "UBIQUITI", "FIBERHOME", "FURUKAWA", "GREATEK", "MULTILASER"];
  for (const m of marcas) if (d.includes(m)) return m.replace("TPLINK", "TP-LINK");
  return null;
}

async function ixcListar(token: string, endpoint: string, payload: Record<string, string>) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) params.append(k, v);
  const res = await fetch(`${IXC_BASE_URL}/${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${btoa(token)}`,
      ixcsoft: "listar",
    },
    body: params.toString(),
  });
  const t = await res.text();
  try { return JSON.parse(t); } catch { return { registros: [], total: "0" }; }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const TOKEN = Deno.env.get("DEVLEM1_API_TOKEN")!;
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  const body = await req.json().catch(() => ({}));
  const maxPages = Number(body?.max_pages ?? 200);
  const rp = Number(body?.rp ?? 500);

  const { data: runRow } = await admin
    .from("last_mile_sync_runs")
    .insert({ tipo: "parque", status: "running" })
    .select("id").single();
  const runId = runRow?.id;

  let page = 1;
  let processados = 0, novos = 0, atualizados = 0, erros = 0;
  const modelosCache = new Map<string, string>(); // ixc_produto_id -> modelo uuid

  // pré-carrega modelos existentes
  const { data: modelosExistentes } = await admin.from("last_mile_equipamento_modelo").select("id, ixc_produto_id");
  for (const m of modelosExistentes ?? []) modelosCache.set(m.ixc_produto_id, m.id);

  try {
    while (page <= maxPages) {
      const resp = await ixcListar(TOKEN, "cliente_contrato_comodato", {
        qtype: "cliente_contrato_comodato.status_comodato",
        query: "E",
        oper: "=",
        page: String(page),
        rp: String(rp),
        sortname: "cliente_contrato_comodato.id",
        sortorder: "asc",
      });
      const regs: any[] = resp?.registros ?? [];
      if (regs.length === 0) break;

      // upsert modelos únicos deste batch
      const modelosBatch = new Map<string, { descricao: string }>();
      for (const r of regs) {
        const pid = String(r.id_produto ?? "");
        if (pid && !modelosCache.has(pid) && !modelosBatch.has(pid)) {
          modelosBatch.set(pid, { descricao: String(r.descricao ?? "") });
        }
      }
      if (modelosBatch.size > 0) {
        const rows = Array.from(modelosBatch.entries()).map(([pid, v]) => ({
          ixc_produto_id: pid,
          descricao: v.descricao,
          categoria: classificarCategoria(v.descricao),
          fabricante: extrairFabricante(v.descricao),
        }));
        const { data: upserted, error: mErr } = await admin
          .from("last_mile_equipamento_modelo")
          .upsert(rows, { onConflict: "ixc_produto_id" })
          .select("id, ixc_produto_id");
        if (mErr) console.error("modelo upsert", mErr);
        for (const m of upserted ?? []) modelosCache.set(m.ixc_produto_id, m.id);
      }

      // upsert equipamentos
      const equipRows = regs.map((r) => {
        const pid = String(r.id_produto ?? "");
        return {
          ixc_comodato_id: String(r.id),
          ixc_cliente_id: String(r.id_login ?? "") || null,
          ixc_contrato_id: String(r.id_contrato ?? "") || null,
          ixc_produto_id: pid || null,
          modelo_id: modelosCache.get(pid) ?? null,
          descricao: String(r.descricao ?? "") || null,
          mac: String(r.mac ?? "") || null,
          serial: String(r.numero_serie ?? "") || null,
          patrimonio: String(r.numero_patrimonial ?? "") || null,
          status_comodato: String(r.status_comodato ?? "") || null,
          filial_id: String(r.filial_id ?? "") || null,
          data_comodato: r.data && /^\d{4}-\d{2}-\d{2}/.test(String(r.data)) ? String(r.data).slice(0, 10) : null,
          synced_at: new Date().toISOString(),
        };
      });

      const { error: eErr, count } = await admin
        .from("last_mile_equipamento")
        .upsert(equipRows, { onConflict: "ixc_comodato_id", count: "exact" });
      if (eErr) { erros += equipRows.length; console.error("equip upsert", eErr); }
      else { processados += equipRows.length; atualizados += (count ?? 0); }

      if (regs.length < rp) break;
      page++;
    }

    // marca como não-instalados os que sumiram do IXC (opcional: deletar antigos)
    // por enquanto mantemos histórico

    await admin.from("last_mile_sync_runs").update({
      status: "success", finished_at: new Date().toISOString(),
      processados, novos, atualizados, erros,
      mensagem: `páginas processadas: ${page - 1}`,
    }).eq("id", runId);

    return new Response(JSON.stringify({ ok: true, processados, atualizados, paginas: page - 1 }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    await admin.from("last_mile_sync_runs").update({
      status: "error", finished_at: new Date().toISOString(),
      processados, erros, mensagem: (e as Error).message,
    }).eq("id", runId);
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
