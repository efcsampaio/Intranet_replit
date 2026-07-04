// k2cob-sync-contratos-cancelados
// Puxa do IXC os contratos dos clientes que já cancelaram (últimos N meses)
// e popula public.churn_contratos_hist. Usado para calcular quantos cancelamentos
// aconteceram com o contrato ainda vigente (data_renovacao > data_cancelamento).
//
// POST body: { months?: number (default 12), batch_size?: number (default 200), max_batches?: number (default 8) }
// Continua de onde parou usando id_contrato ausente em churn_contratos_hist.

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
  const res = await fetch(`${IXC_BASE_URL}/${endpoint}`, {
    method: "POST",
    headers,
    body: params.toString(),
  });
  const text = await res.text();
  try { return JSON.parse(text); } catch { throw new Error(`IXC ${endpoint} non-json: ${text.slice(0, 200)}`); }
}

function toDate(v: unknown): string | null {
  const t = String(v ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
  if (t.startsWith("0000") || t === "0000-00-00") return null;
  return t;
}
function toNumber(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}
function cleanText(v: unknown): string | null {
  const t = String(v ?? "").trim();
  return !t || t === "0" ? null : t;
}
function json(body: any, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || "";
    if (!IXC_TOKEN) return json({ error: "DEVLEM1_API_TOKEN not configured" }, 500);

    const body = await req.json().catch(() => ({}));
    const months: number = Math.max(1, Math.min(24, Number(body.months ?? 12)));
    const batchSize: number = Math.max(20, Math.min(300, Number(body.batch_size ?? 200)));
    const maxBatches: number = Math.max(1, Math.min(20, Number(body.max_batches ?? 8)));

    const cutoff = new Date();
    cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
    const cutoffIso = cutoff.toISOString().slice(0, 10);

    // Pega id_contrato dos cancelados que AINDA não estão em churn_contratos_hist
    const { data: pendentes, error: eq } = await admin
      .from("clientes_ixc")
      .select("id_contrato, id_cliente, data_cancelamento, data_ativacao")
      .not("data_cancelamento", "is", null)
      .gte("data_cancelamento", cutoffIso)
      .order("data_cancelamento", { ascending: false })
      .limit(batchSize * maxBatches * 3);
    if (eq) throw eq;
    if (!pendentes?.length) return json({ ok: true, processed: 0, message: "sem cancelados no período" });

    // Filtra os que já estão sincronizados
    const ids = pendentes.map((r: any) => Number(r.id_contrato)).filter(Boolean);
    const { data: jaExistentes } = await admin
      .from("churn_contratos_hist")
      .select("id_contrato")
      .in("id_contrato", ids);
    const existentes = new Set((jaExistentes ?? []).map((r: any) => Number(r.id_contrato)));
    const faltantes = pendentes.filter((r: any) => !existentes.has(Number(r.id_contrato)));

    if (!faltantes.length) return json({ ok: true, processed: 0, message: "tudo já sincronizado" });

    // Processa em batches, buscando por id no IXC (cliente_contrato.id, OP=IN)
    let processed = 0;
    let ixcHits = 0;
    let inserted = 0;
    const cancelamentoMap = new Map<number, { data_cancelamento: string | null; id_cliente: number | null }>();
    for (const r of faltantes) {
      cancelamentoMap.set(Number(r.id_contrato), {
        data_cancelamento: r.data_cancelamento ?? null,
        id_cliente: r.id_cliente ? Number(r.id_cliente) : null,
      });
    }

    const startIso = new Date().toISOString();

    for (let b = 0; b < maxBatches; b++) {
      const slice = faltantes.slice(b * batchSize, (b + 1) * batchSize);
      if (!slice.length) break;
      const idsSlice = slice.map((r: any) => String(r.id_contrato));

      const payload = {
        qtype: "cliente_contrato.id",
        query: idsSlice.join(","),
        oper: "IN",
        page: "1",
        rp: String(idsSlice.length),
        sortname: "cliente_contrato.id",
        sortorder: "asc",
      };

      const resp = await ixcRequest(IXC_TOKEN, "cliente_contrato", payload);
      const rows: any[] = Array.isArray(resp?.registros) ? resp.registros : [];
      ixcHits += rows.length;

      if (!rows.length) { processed += slice.length; continue; }

      const upsertRows = rows.map((rec) => {
        const idContrato = Number(rec.id);
        const meta = cancelamentoMap.get(idContrato);
        return {
          id_contrato: idContrato,
          id_cliente: rec.id_cliente ? Number(rec.id_cliente) : (meta?.id_cliente ?? null),
          data_ativacao: toDate(rec.data_ativacao),
          data_renovacao: toDate(rec.data_renovacao),
          data_cancelamento: meta?.data_cancelamento ?? null,
          fidelidade_meses: toNumber(rec.fidelidade) ? Math.round(toNumber(rec.fidelidade)!) : null,
          status_contrato: cleanText(rec.status),
          synced_at: new Date().toISOString(),
        };
      });

      const { error: upErr } = await admin
        .from("churn_contratos_hist")
        .upsert(upsertRows, { onConflict: "id_contrato" });
      if (upErr) throw upErr;

      inserted += upsertRows.length;
      processed += slice.length;
    }

    const restante = Math.max(0, faltantes.length - processed);

    return json({
      ok: true,
      months,
      pendentes_periodo: pendentes.length,
      ja_sincronizados: existentes.size,
      faltantes_no_inicio: faltantes.length,
      processed,
      ixc_hits: ixcHits,
      inserted,
      restante,
      incompleto: restante > 0,
      started_at: startIso,
      finished_at: new Date().toISOString(),
    });
  } catch (e: any) {
    console.error("[k2cob-sync-contratos-cancelados]", e?.stack || e?.message || String(e));
    return json({ error: e?.message ?? String(e) }, 500);
  }
});
