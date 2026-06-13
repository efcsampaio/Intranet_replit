// Helper compartilhado: busca o código PIX (copia-e-cola) da parcela em aberto
// mais antiga de um contrato no IXC. Usado pelo webhook do WhatsApp quando o
// cliente clica em "Quero receber o PIX" nos templates de cobrança K2Cob.

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";

export interface PixResult {
  ok: boolean;
  code?: string;          // copia-e-cola (EMV)
  valor?: string;         // ex: "129,90"
  vencimento?: string;    // dd/mm/aaaa
  tituloId?: string;
  error?: string;
}

async function ixcPost(apiToken: string, endpoint: string, payload: Record<string, string>, listar = false) {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(apiToken)}`,
  };
  if (listar) headers["ixcsoft"] = "listar";
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) params.append(k, v);
  const res = await fetch(`${IXC_BASE_URL}/${endpoint}`, {
    method: "POST",
    headers,
    body: params.toString(),
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`IXC ${endpoint}: non-json (${text.slice(0, 120)})`);
  }
}

function fmtMoney(v: unknown): string {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "0").replace(/\./g, "").replace(",", "."));
  if (!Number.isFinite(n)) return "0,00";
  return n.toFixed(2).replace(".", ",");
}

function fmtDate(iso: unknown): string {
  const s = String(iso ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
  const [y, m, d] = s.split("-");
  return `${d}/${m}/${y}`;
}

// Vasculha o payload do get_pix em busca de uma string EMV (PIX copia-e-cola)
// que começa com "000201" (Payload Format Indicator do BR Code).
function findEmv(obj: any): string | null {
  if (!obj) return null;
  if (typeof obj === "string") {
    if (obj.startsWith("000201") && obj.length > 80) return obj;
    return null;
  }
  if (Array.isArray(obj)) {
    for (const it of obj) {
      const r = findEmv(it);
      if (r) return r;
    }
    return null;
  }
  if (typeof obj === "object") {
    for (const k of Object.keys(obj)) {
      const r = findEmv(obj[k]);
      if (r) return r;
    }
  }
  return null;
}

export async function fetchPixForContract(
  apiToken: string,
  contractId: string | number,
): Promise<PixResult> {
  if (!apiToken) return { ok: false, error: "missing_ixc_token" };
  const cid = String(contractId ?? "").trim();
  if (!cid) return { ok: false, error: "missing_contract_id" };

  // 1) parcela mais antiga em aberto (status=A) do contrato
  const grid = JSON.stringify([
    { TB: "fn_areceber.id_contrato", OP: "=", P: cid },
    { TB: "fn_areceber.status", OP: "=", P: "A" },
  ]);
  let lista: any;
  try {
    lista = await ixcPost(apiToken, "fn_areceber", {
      qtype: "fn_areceber.id",
      query: "",
      oper: "=",
      page: "1",
      rp: "1",
      sortname: "fn_areceber.data_vencimento",
      sortorder: "asc",
      grid_param: grid,
    }, true);
  } catch (e) {
    return { ok: false, error: `ixc_list_fail:${(e as Error).message}` };
  }
  const titulo = Array.isArray(lista?.registros) ? lista.registros[0] : null;
  if (!titulo?.id) return { ok: false, error: "no_open_title" };

  const valor = fmtMoney(titulo.valor_aberto || titulo.valor);
  const vencimento = fmtDate(titulo.data_vencimento);
  const tituloId = String(titulo.id);

  // 2) busca PIX vinculado
  let pix: any;
  try {
    pix = await ixcPost(apiToken, "get_pix", { id: tituloId });
  } catch (e) {
    return { ok: false, valor, vencimento, tituloId, error: `get_pix_fail:${(e as Error).message}` };
  }

  if (pix?.type === "error") {
    return { ok: false, valor, vencimento, tituloId, error: `ixc:${pix.mensagem || pix.message || "erro"}` };
  }

  const code = findEmv(pix);
  if (!code) {
    return { ok: false, valor, vencimento, tituloId, error: "emv_not_found" };
  }

  return { ok: true, code, valor, vencimento, tituloId };
}

// Pré-gera e cacheia o PIX (copia-e-cola) de um alvo K2Cob direto na tabela
// k2cob_contratos_alvo. Usado pelos disparos automáticos/manuais para que,
// quando o cliente clicar em "Quero receber o PIX", o EMV já esteja pronto e
// não dependa de chamada ao IXC em tempo real.
//
// Não lança: registra `pix_last_error` em caso de falha e retorna o resultado
// para o caller decidir se loga/notifica.
export async function prepareAndCachePix(
  admin: { from: (t: string) => any },
  params: {
    apiToken: string;
    alvoId: string;
    contractId: string | number;
  },
): Promise<PixResult> {
  const { apiToken, alvoId, contractId } = params;
  const result = await fetchPixForContract(apiToken, contractId);
  const nowIso = new Date().toISOString();
  try {
    await admin
      .from("k2cob_contratos_alvo")
      .update({
        pix_emv: result.ok ? result.code ?? null : null,
        pix_valor: result.valor ?? null,
        pix_vencimento: result.vencimento ?? null,
        pix_titulo_id: result.tituloId ?? null,
        pix_cached_at: nowIso,
        pix_last_error: result.ok ? null : (result.error ?? "unknown"),
      })
      .eq("id", alvoId);
  } catch (e) {
    console.warn("[prepareAndCachePix] cache update failed:", (e as Error).message);
  }
  return result;
}
