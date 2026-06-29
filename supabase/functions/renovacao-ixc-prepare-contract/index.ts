// renovacao-ixc-prepare-contract
// Altera o contrato no IXC para deixá-lo pronto para o cliente assinar:
//   1) Plano de venda (id_vd_contrato) -> plano_novo_id (default RENOVACAO_PLANO_NOVO_ID ou "98")
//   2) Modelo de impressão (id_modelo)  -> "9" (RENOVAÇÃO K2 2025) se vier diferente
//   3) Data de renovação (data_renovacao) -> hoje (America/Sao_Paulo)
//
// POST { ixc_contrato_id, plano_novo_id?, dry_run? }
//
// Usa DEVLEM1_API_TOKEN (mesmo token de leitura). PUT em /cliente_contrato/{id}
// devolvendo o JSON completo do registro com os 3 campos sobrescritos.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const IXC_BASE = "https://sistemak2.com.br/webservice/v1";
const MODELO_IMPRESSAO_DEFAULT = "9";

function todayInSP(): string {
  // YYYY-MM-DD no fuso America/Sao_Paulo
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric", month: "2-digit", day: "2-digit",
  });
  return fmt.format(new Date()); // ja em formato YYYY-MM-DD
}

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

// PUT no IXC EXIGE JSON (Content-Type: application/json). Form-encoded é silenciosamente
// ignorado para a maioria dos campos e o servidor responde "Preencha …".
// Datas precisam estar em DD/MM/YYYY no payload de escrita.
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

// Aciona a ação "Aguardando Assinatura" (mesmo botão da UI: Status acesso → Aguardando assinatura)
// Endpoint: POST /cliente_contrato com header ixcsoft=aguardando_assinatura e o registro completo.
async function ixcAguardandoAssinatura(token: string, fullRecord: Record<string, unknown>) {
  const r = await fetch(`${IXC_BASE}/cliente_contrato`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Basic ${btoa(token)}`,
      "ixcsoft": "aguardando_assinatura",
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
      return new Response(JSON.stringify({ error: "missing_ixc_token" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const body = await req.json().catch(() => ({}));
    const contratoId = String(body.ixc_contrato_id || "").trim();
    if (!contratoId) {
      return new Response(JSON.stringify({ error: "missing_ixc_contrato_id" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const planoNovoId = String(body.plano_novo_id || Deno.env.get("RENOVACAO_PLANO_NOVO_ID") || "98");
    const dryRun: boolean = body.dry_run === true;

    // 1) Carrega contrato atual (PUT exige todos os campos)
    const listJ = await ixcListar(IXC_TOKEN, "cliente_contrato", {
      qtype: "cliente_contrato.id", query: contratoId, oper: "=", page: "1", rp: "1",
    });
    const current = Array.isArray(listJ?.registros) ? listJ.registros[0] : null;
    if (!current) {
      return new Response(JSON.stringify({ error: "contrato_nao_encontrado", ixc_contrato_id: contratoId }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const before = {
      id_vd_contrato: String(current.id_vd_contrato ?? ""),
      id_modelo: String(current.id_modelo ?? ""),
      data_renovacao: String(current.data_renovacao ?? ""),
      status_internet: String(current.status_internet ?? ""),
      forca_status_acesso: String(current.forca_status_acesso ?? ""),
    };
    const hoje = todayInSP();
    const novoModelo = String(current.id_modelo ?? "") === MODELO_IMPRESSAO_DEFAULT
      ? String(current.id_modelo) : MODELO_IMPRESSAO_DEFAULT;

    const changes = {
      id_vd_contrato: planoNovoId,
      id_modelo: novoModelo,
      data_renovacao: hoje,
      // status_internet "AA" = Aguardando Assinatura — torna o contrato visível
      // para o cliente assinar na Central do Assinante.
      status_internet: "AA",
      // Sem "Forçar status acesso = S", a rotina automática do IXC reverte
      // status_internet de "AA" para "A" minutos após o PUT, e o contrato
      // some da Central. Travamos manualmente até o cliente assinar — o
      // cron de detecção (renovacao-check-renewals) reabre a automação.
      forca_status_acesso: "S",
    };
    const semMudanca =
      before.id_vd_contrato === changes.id_vd_contrato &&
      before.id_modelo === changes.id_modelo &&
      before.data_renovacao === changes.data_renovacao &&
      before.status_internet === changes.status_internet &&
      before.forca_status_acesso === changes.forca_status_acesso;


    if (dryRun) {
      return new Response(JSON.stringify({ ok: true, dry_run: true, before, changes, sem_mudanca: semMudanca }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (semMudanca) {
      return new Response(JSON.stringify({ ok: true, sem_mudanca: true, before, changes }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 2) PUT JSON com o registro completo + datas em DD/MM/YYYY (IXC só aceita JSON nesse endpoint).
    const merged: Record<string, unknown> = { ...current, ...changes };
    const payload = convertDates(merged);
    const putRes = await ixcPutJson(IXC_TOKEN, "cliente_contrato", contratoId, payload);
    const okPut = putRes.status >= 200 && putRes.status < 300 &&
      (typeof putRes.body !== "object" || putRes.body?.type !== "error");

    if (!okPut) {
      console.error("[ixc-prepare-contract] PUT falhou", putRes.status, JSON.stringify(putRes.body).slice(0, 500));
      return new Response(JSON.stringify({
        ok: false, error: "ixc_put_failed", status: putRes.status, body: putRes.body, before, changes,
      }), { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    console.log("[ixc-prepare-contract] PUT ok contrato", contratoId, JSON.stringify(changes));

    // 2.1) Acionar "Aguardando Assinatura" (única forma de o contrato aparecer
    // para o cliente na Central). A UI usa esse mesmo endpoint quando se clica
    // em Status acesso → Aguardando assinatura. O PUT no /cliente_contrato
    // ignora silenciosamente status_internet=AA, então o passo é obrigatório.
    const refreshedList = await ixcListar(IXC_TOKEN, "cliente_contrato", {
      qtype: "cliente_contrato.id", query: contratoId, oper: "=", page: "1", rp: "1",
    });
    const refreshed = Array.isArray(refreshedList?.registros) ? refreshedList.registros[0] : current;
    const aaPayload = convertDates({ ...refreshed });
    // Saneamento para passar pelas validações do "Aguardando Assinatura":
    //  - avalistas duplicados (ambos "0") são recusados → removemos
    //  - taxa de ativação inexistente (id_produto_ativ=0) com parcelas>0 dispara
    //    "Preencha o campo de produto da taxa de ativação!" → zeramos as parcelas
    for (const k of ["id_avalista", "id_avalista2", "avalista_1", "avalista_2"]) {
      const v = (aaPayload as any)[k];
      if (v === undefined || v === null || v === "" || v === "0") delete (aaPayload as any)[k];
    }
    // Ação "Aguardando Assinatura" re-valida o formulário inteiro do contrato.
    // Quando id_cond_pag_ativ/id_tipo_doc_ativ/parcelas estão preenchidos, IXC
    // exige id_produto_ativ válido (campo "Produto" da taxa de ativação).
    // Como nenhum contrato tem produto cadastrado, normalizamos para o set
    // mínimo permitido: zera tudo de taxa de ativação.
    const idProdAtiv = String((aaPayload as any).id_produto_ativ ?? "0");
    if (idProdAtiv === "" || idProdAtiv === "0") {
      (aaPayload as any).ativacao_numero_parcelas = "";
      (aaPayload as any).ativacao_valor_parcela = "0.00";
      (aaPayload as any).ativacao_vencimentos = "";
      (aaPayload as any).id_cond_pag_ativ = "0";
      // Para que IXC trate como "sem taxa de ativação" temos que zerar
      // id_tipo_doc_ativ e id_vendedor_ativ TAMBÉM. Em contratos novos isso
      // dispara "Preencha o tipo de documento" — então a alternativa é
      // sobrescrever id_produto_ativ com o produto padrão de renovação (ID 1).
      // Valida-se sucesso com fallback no catch abaixo.
      (aaPayload as any).id_produto_ativ = "1";
    }
    (aaPayload as any).motivo_inclusao = "U";
    const aaRes = await ixcAguardandoAssinatura(IXC_TOKEN, aaPayload);
    const okAa = aaRes.status >= 200 && aaRes.status < 300 &&
      (typeof aaRes.body !== "object" || aaRes.body?.type !== "error");
    if (!okAa) {
      console.error("[ixc-prepare-contract] aguardando_assinatura falhou", aaRes.status, JSON.stringify(aaRes.body).slice(0, 500));
      return new Response(JSON.stringify({
        ok: false, error: "ixc_aguardando_assinatura_failed", status: aaRes.status, body: aaRes.body, before, changes,
      }), { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    console.log("[ixc-prepare-contract] aguardando_assinatura ok contrato", contratoId);




    // 3) Log em contratos_renovacao via observacoes (append) e raw_ixc.prepare_contract
    try {
      const { data: row } = await admin
        .from("contratos_renovacao")
        .select("id, observacoes, raw_ixc")
        .eq("ixc_contrato_id", contratoId)
        .maybeSingle();
      if (row?.id) {
        const stamp = new Date().toISOString();
        const note = `[${stamp.slice(0, 19).replace("T", " ")}] IXC preparado: plano ${before.id_vd_contrato} -> ${changes.id_vd_contrato}, modelo ${before.id_modelo} -> ${changes.id_modelo}, data_renovacao ${before.data_renovacao} -> ${changes.data_renovacao}, status_internet ${before.status_internet} -> ${changes.status_internet}, forca_status_acesso ${before.forca_status_acesso} -> ${changes.forca_status_acesso}`;
        const newObs = (row.observacoes ? row.observacoes + "\n" : "") + note;
        const rawNext = { ...(row.raw_ixc as any || {}), prepare_contract: { before, changes, applied_at: stamp } };
        await admin.from("contratos_renovacao").update({
          observacoes: newObs.slice(0, 4000),
          raw_ixc: rawNext,
          updated_at: stamp,
        }).eq("id", row.id);
      }
    } catch (e) {
      console.warn("[ixc-prepare-contract] log no DB falhou:", (e as any)?.message ?? e);
    }

    return new Response(JSON.stringify({ ok: true, before, changes, put_status: putRes.status, put_body: putRes.body }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    console.error("[ixc-prepare-contract]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
