// renovacao-ixc-revert-contract
// Reverte no IXC as alterações feitas por renovacao-ixc-prepare-contract.
// Restaura: id_vd_contrato, id_modelo, data_renovacao, status_internet,
//           forca_status_acesso — a partir de raw_ixc.prepare_contract.before.
//
// POST { ixc_contrato_id, dry_run?, reason? }
//
// Se não houver snapshot 'before' salvo, retorna 422 (nada para reverter).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const IXC_BASE = "https://sistemak2.com.br/webservice/v1";

async function ixcListar(token: string, endpoint: string, payload: Record<string, unknown>) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) params.append(k, String(v));
  const r = await fetch(`${IXC_BASE}/${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Authorization": `Basic ${btoa(token)}`,
      "ixcsoft": "listar",
    },
    body: params.toString(),
  });
  const t = await r.text();
  try { return JSON.parse(t); } catch { return null; }
}

function convertDates(rec: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const dateRe = /^(\d{4})-(\d{2})-(\d{2})$/;
  for (const [k, v] of Object.entries(rec)) {
    if (typeof v === "string") {
      if (v === "0000-00-00") { out[k] = ""; continue; }
      const m = v.match(dateRe);
      if (m) { out[k] = `${m[3]}/${m[2]}/${m[1]}`; continue; }
    }
    out[k] = v;
  }
  return out;
}

async function ixcPutJson(token: string, endpoint: string, id: string, fullRecord: Record<string, unknown>) {
  const r = await fetch(`${IXC_BASE}/${endpoint}/${id}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Basic ${btoa(token)}`,
    },
    body: JSON.stringify(fullRecord),
  });
  const text = await r.text();
  let parsed: any = null;
  try { parsed = JSON.parse(text); } catch {}
  return { status: r.status, body: parsed ?? text };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || Deno.env.get("IXC_API_TOKEN");
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    if (!IXC_TOKEN) {
      return new Response(JSON.stringify({ error: "missing_ixc_token" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const body = await req.json().catch(() => ({}));
    const contratoId = String(body.ixc_contrato_id || "").trim();
    const reason = String(body.reason || "cliente_recusou_presente");
    const dryRun: boolean = body.dry_run === true;
    if (!contratoId) {
      return new Response(JSON.stringify({ error: "missing_ixc_contrato_id" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // 1) Snapshot 'before' salvo pelo prepare-contract
    const { data: renovRow } = await admin
      .from("contratos_renovacao")
      .select("id, observacoes, raw_ixc, plano_revertido_at")
      .eq("ixc_contrato_id", contratoId)
      .maybeSingle();

    if (!renovRow) {
      return new Response(JSON.stringify({ error: "contrato_nao_encontrado_no_crm", ixc_contrato_id: contratoId }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    if (renovRow.plano_revertido_at && !body.allow_redo) {
      return new Response(JSON.stringify({ ok: true, sem_mudanca: true, message: "ja_revertido", plano_revertido_at: renovRow.plano_revertido_at }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const before = (renovRow.raw_ixc as any)?.prepare_contract?.before;
    if (!before || !before.id_vd_contrato) {
      return new Response(JSON.stringify({
        ok: false, error: "sem_snapshot_before",
        message: "Não há registro do plano original (raw_ixc.prepare_contract.before). Cliente provavelmente não teve alteração via Renov_IA; reversão não aplicável.",
      }), { status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // 2) Carrega contrato atual
    const listJ = await ixcListar(IXC_TOKEN, "cliente_contrato", {
      qtype: "cliente_contrato.id", query: contratoId, oper: "=", page: "1", rp: "1",
    });
    const current = Array.isArray(listJ?.registros) ? listJ.registros[0] : null;
    if (!current) {
      return new Response(JSON.stringify({ error: "contrato_nao_encontrado_no_ixc", ixc_contrato_id: contratoId }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const changes = {
      id_vd_contrato: String(before.id_vd_contrato),
      id_modelo: String(before.id_modelo || ""),
      data_renovacao: String(before.data_renovacao || ""),
      status_internet: String(before.status_internet || "A"),
      forca_status_acesso: String(before.forca_status_acesso || "N"),
    };

    const semMudanca =
      String(current.id_vd_contrato ?? "") === changes.id_vd_contrato &&
      String(current.status_internet ?? "") === changes.status_internet;

    if (dryRun) {
      return new Response(JSON.stringify({ ok: true, dry_run: true, before: current, changes, sem_mudanca: semMudanca }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    let putRes: any = { status: 200, body: { skipped: "sem_mudanca" } };
    if (!semMudanca) {
      const merged: Record<string, unknown> = { ...current, ...changes };
      const payload = convertDates(merged);
      putRes = await ixcPutJson(IXC_TOKEN, "cliente_contrato", contratoId, payload);
      const okPut = putRes.status >= 200 && putRes.status < 300 &&
        (typeof putRes.body !== "object" || putRes.body?.type !== "error");
      if (!okPut) {
        console.error("[ixc-revert-contract] PUT falhou", putRes.status, JSON.stringify(putRes.body).slice(0, 500));
        return new Response(JSON.stringify({ ok: false, error: "ixc_put_failed", ...putRes, changes }),
          { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    // 3) Log no DB
    const stamp = new Date().toISOString();
    const note = `[${stamp.slice(0, 19).replace("T", " ")}] IXC revertido (motivo: ${reason}): plano -> ${changes.id_vd_contrato}, status_internet -> ${changes.status_internet}`;
    const newObs = (renovRow.observacoes ? renovRow.observacoes + "\n" : "") + note;
    const rawNext = { ...(renovRow.raw_ixc as any || {}), revert_contract: { changes, reason, applied_at: stamp } };
    await admin.from("contratos_renovacao").update({
      observacoes: newObs.slice(0, 4000),
      raw_ixc: rawNext,
      plano_revertido_at: stamp,
      updated_at: stamp,
    }).eq("id", renovRow.id);

    return new Response(JSON.stringify({ ok: true, changes, put_status: putRes.status, put_body: putRes.body }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e: any) {
    console.error("[renovacao-ixc-revert-contract]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
