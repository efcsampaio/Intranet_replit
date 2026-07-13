// Helper compartilhado: busca o código PIX (copia-e-cola) da parcela em aberto
// mais antiga de um contrato no IXC. Usado pelo webhook do WhatsApp quando o
// cliente clica em "Quero receber o PIX" nos templates de cobrança K2Cob.

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";

export interface PixResult {
  ok: boolean;
  code?: string;          // copia-e-cola (EMV)
  valor?: string;         // valor final do PIX, com multa/juros quando o QR dinâmico informar (ex: "129,90")
  valorOriginal?: string; // valor original do título, sem encargos, quando disponível no QR dinâmico
  multa?: string;
  juros?: string;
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
  let n: number;
  if (typeof v === "number") {
    n = v;
  } else {
    const s = String(v ?? "0").trim();
    // Se tem vírgula → formato BR ("1.234,56"): remove pontos (milhar) e troca vírgula por ponto.
    // Se não tem vírgula → assume ponto decimal padrão ("99.90" ou "9990").
    if (s.includes(",")) {
      n = parseFloat(s.replace(/\./g, "").replace(",", "."));
    } else {
      n = parseFloat(s);
    }
  }
  if (!Number.isFinite(n)) return "0,00";
  return n.toFixed(2).replace(".", ",");
}

function fmtDate(iso: unknown): string {
  const s = String(iso ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return "";
  const [y, m, d] = s.split("-");
  return `${d}/${m}/${y}`;
}

function parseEmvTlv(s: string): Array<{ tag: string; value: string }> {
  const out: Array<{ tag: string; value: string }> = [];
  let i = 0;
  while (i + 4 <= s.length) {
    const tag = s.slice(i, i + 2);
    const len = Number(s.slice(i + 2, i + 4));
    if (!/^\d{2}$/.test(tag) || !Number.isFinite(len) || len < 0) break;
    const start = i + 4;
    const end = start + len;
    if (end > s.length) break;
    out.push({ tag, value: s.slice(start, end) });
    i = end;
  }
  return out;
}

function extractDynamicPixUrl(emv: string): string | null {
  const merchantAccount = parseEmvTlv(emv).find((f) => f.tag === "26")?.value;
  if (!merchantAccount) return null;
  const location = parseEmvTlv(merchantAccount).find((f) => f.tag === "25")?.value;
  if (!location) return null;
  return /^https?:\/\//i.test(location) ? location : `https://${location}`;
}

function decodeBase64UrlJson(part: string): any | null {
  try {
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
    const bin = atob(b64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

export async function fetchPixDetailsFromEmv(emv: string): Promise<Partial<PixResult>> {
  const url = extractDynamicPixUrl(emv);
  if (!url) return {};
  const res = await fetch(url, {
    headers: { "Accept": "application/json, application/jose, text/plain;q=0.9" },
  });
  if (!res.ok) return {};
  const text = (await res.text()).trim();
  let payload: any = null;
  if (text.startsWith("{")) {
    try { payload = JSON.parse(text); } catch { payload = null; }
  } else {
    const parts = text.split(".");
    if (parts.length >= 2) payload = decodeBase64UrlJson(parts[1]);
  }
  const valor = payload?.valor ?? {};
  return {
    valor: valor.final != null ? fmtMoney(valor.final) : (valor.original != null ? fmtMoney(valor.original) : undefined),
    valorOriginal: valor.original != null ? fmtMoney(valor.original) : undefined,
    multa: valor.multa != null ? fmtMoney(valor.multa) : undefined,
    juros: valor.juros != null ? fmtMoney(valor.juros) : undefined,
    vencimento: payload?.calendario?.dataDeVencimento ? fmtDate(payload.calendario.dataDeVencimento) : undefined,
  };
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

import { adminLogin, fetchPixCodeViaSession } from "./ixc-session.ts";

// Lista a parcela mais antiga em aberto (status=A) de um contrato no IXC.
// Usa o webservice público (Basic auth com apiToken).
async function findOldestOpenTitle(apiToken: string, contractId: string) {
  const grid = JSON.stringify([
    { TB: "fn_areceber.id_contrato", OP: "=", P: contractId },
    { TB: "fn_areceber.status", OP: "=", P: "A" },
  ]);
  const lista = await ixcPost(apiToken, "fn_areceber", {
    qtype: "fn_areceber.id",
    query: "",
    oper: "=",
    page: "1",
    rp: "1",
    sortname: "fn_areceber.data_vencimento",
    sortorder: "asc",
    grid_param: grid,
  }, true);
  const titulo = Array.isArray(lista?.registros) ? lista.registros[0] : null;
  return titulo;
}

// Busca um título específico por id. Retorna null se não existir.
async function fetchTitleById(apiToken: string, tituloId: string) {
  const grid = JSON.stringify([
    { TB: "fn_areceber.id", OP: "=", P: tituloId },
  ]);
  const lista = await ixcPost(apiToken, "fn_areceber", {
    qtype: "fn_areceber.id",
    query: tituloId,
    oper: "=",
    page: "1",
    rp: "1",
    sortname: "fn_areceber.id",
    sortorder: "asc",
    grid_param: grid,
  }, true);
  return Array.isArray(lista?.registros) ? lista.registros[0] : null;
}

// Busca PIX para um TÍTULO específico (ex.: o pix_titulo_id gravado no alvo
// no momento do disparo do template). Garante consistência entre o valor/venc
// mostrado no template e o EMV entregue no clique.
//
// Se o título não estiver mais aberto (status != 'A') retorna
// { ok:false, error:'titulo_not_open' } — o caller deve cair para fallback
// em fetchPixForContract (mais antigo em aberto).
export async function fetchPixForTitle(
  apiToken: string,
  tituloId: string | number,
  opts?: { sessionCookie?: string },
): Promise<PixResult> {
  if (!apiToken) return { ok: false, error: "missing_ixc_token" };
  const tid = String(tituloId ?? "").trim();
  if (!tid) return { ok: false, error: "missing_titulo_id" };

  let titulo: any;
  try {
    titulo = await fetchTitleById(apiToken, tid);
  } catch (e) {
    return { ok: false, error: `ixc_title_fetch:${(e as Error).message}` };
  }
  if (!titulo?.id) return { ok: false, error: "titulo_not_found" };
  if (String(titulo.status).toUpperCase() !== "A") {
    return { ok: false, tituloId: tid, error: "titulo_not_open" };
  }

  const valorTitulo = fmtMoney(titulo.valor_aberto || titulo.valor);
  const vencimentoTitulo = fmtDate(titulo.data_vencimento);

  let cookie = opts?.sessionCookie ?? "";
  if (!cookie) {
    const user = Deno.env.get("IXC_ADMIN_USERNAME") || "";
    const pass = Deno.env.get("IXC_ADMIN_PASSWORD") || "";
    if (!user || !pass) {
      return { ok: false, valor: valorTitulo, vencimento: vencimentoTitulo, tituloId: tid, error: "missing_ixc_admin_credentials" };
    }
    const login = await adminLogin(user, pass);
    if (!login.ok) {
      return { ok: false, valor: valorTitulo, vencimento: vencimentoTitulo, tituloId: tid, error: `ixc_login:${login.error || "fail"}` };
    }
    cookie = login.cookie;
  }

  const pix = await fetchPixCodeViaSession(cookie, tid);
  if (!pix.ok || !pix.code) {
    return { ok: false, valor: valorTitulo, vencimento: vencimentoTitulo, tituloId: tid, error: pix.error || "pix_session_fail" };
  }
  const pixDetails: Partial<PixResult> = await fetchPixDetailsFromEmv(pix.code).catch(() => ({}));
  return {
    ok: true,
    code: pix.code,
    valor: pixDetails.valor ?? valorTitulo,
    valorOriginal: pixDetails.valorOriginal ?? valorTitulo,
    multa: pixDetails.multa,
    juros: pixDetails.juros,
    vencimento: pixDetails.vencimento ?? vencimentoTitulo,
    tituloId: tid,
  };
}



// Busca PIX para um contrato. Estratégia:
//   1) Lista a parcela mais antiga em aberto via webservice (Basic apiToken).
//   2) Recupera o EMV chamando o MESMO endpoint do botão "Copiar PIX" do
//      painel admin (botaoAjax_31732 com invoice_id), via cookie de sessão.
//      O get_pix público só devolve PIX quando o IXC já persistiu a cobrança,
//      o que não acontece para os boletos antigos da carteira.
//
// `sessionCookie` é opcional: se omitido, a função faz login admin usando
// IXC_ADMIN_USERNAME / IXC_ADMIN_PASSWORD do ambiente. Para lotes, passe um
// cookie já obtido via adminLogin() para evitar 1 login por chamada.
export async function fetchPixForContract(
  apiToken: string,
  contractId: string | number,
  opts?: { sessionCookie?: string },
): Promise<PixResult> {
  if (!apiToken) return { ok: false, error: "missing_ixc_token" };
  const cid = String(contractId ?? "").trim();
  if (!cid) return { ok: false, error: "missing_contract_id" };

  let titulo: any;
  try {
    titulo = await findOldestOpenTitle(apiToken, cid);
  } catch (e) {
    return { ok: false, error: `ixc_list_fail:${(e as Error).message}` };
  }
  if (!titulo?.id) return { ok: false, error: "no_open_title" };

  const valorTitulo = fmtMoney(titulo.valor_aberto || titulo.valor);
  const vencimentoTitulo = fmtDate(titulo.data_vencimento);
  const tituloId = String(titulo.id);

  // Resolve cookie de sessão admin (passado ou recém-logado)
  let cookie = opts?.sessionCookie ?? "";
  if (!cookie) {
    const user = Deno.env.get("IXC_ADMIN_USERNAME") || "";
    const pass = Deno.env.get("IXC_ADMIN_PASSWORD") || "";
    if (!user || !pass) {
      return { ok: false, valor: valorTitulo, vencimento: vencimentoTitulo, tituloId, error: "missing_ixc_admin_credentials" };
    }
    const login = await adminLogin(user, pass);
    if (!login.ok) {
      return { ok: false, valor: valorTitulo, vencimento: vencimentoTitulo, tituloId, error: `ixc_login:${login.error || "fail"}` };
    }
    cookie = login.cookie;
  }

  const pix = await fetchPixCodeViaSession(cookie, tituloId);
  if (!pix.ok || !pix.code) {
    return { ok: false, valor: valorTitulo, vencimento: vencimentoTitulo, tituloId, error: pix.error || "pix_session_fail" };
  }
  const pixDetails: Partial<PixResult> = await fetchPixDetailsFromEmv(pix.code).catch(() => ({}));
  return {
    ok: true,
    code: pix.code,
    valor: pixDetails.valor ?? valorTitulo,
    valorOriginal: pixDetails.valorOriginal ?? valorTitulo,
    multa: pixDetails.multa,
    juros: pixDetails.juros,
    vencimento: pixDetails.vencimento ?? vencimentoTitulo,
    tituloId,
  };
}

// Pré-gera e cacheia o PIX (copia-e-cola) de um alvo K2Cob direto na tabela
// k2cob_contratos_alvo. Usado pelos disparos automáticos/manuais para que,
// quando o cliente clicar em "Quero receber o PIX", o EMV já esteja pronto e
// não dependa de chamada ao IXC em tempo real.
//
// Não lança: registra `pix_last_error` em caso de falha e retorna o resultado
// para o caller decidir se loga/notifica. Aceita `sessionCookie` opcional
// para reaproveitar a sessão admin em lote.
export async function prepareAndCachePix(
  admin: { from: (t: string) => any },
  params: {
    apiToken: string;
    alvoId: string;
    contractId: string | number;
    sessionCookie?: string;
  },
): Promise<PixResult> {
  const { apiToken, alvoId, contractId, sessionCookie } = params;
  const result = await fetchPixForContract(apiToken, contractId, { sessionCookie });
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

