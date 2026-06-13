// Login admin no painel IXC (sistemak2.com.br) via /api-module/auth/login
// em 2 etapas (email → password) com tratamento de "sessão ativa", e função
// para buscar o código PIX (copia-e-cola) de um título disparando o mesmo
// botão "Copiar PIX" do rel_areceber (botaoAjax_31732 + invoice_id).
//
// Esta é a forma que efetivamente funciona — o get_pix do webservice público
// só retorna EMV quando o IXC tem cobrança PIX persistida, o que não acontece
// para os boletos antigos da carteira. O painel admin sempre gera/recupera o
// EMV no momento do clique.

const IXC_HOST = "https://sistemak2.com.br";
const LOGIN_URL = `${IXC_HOST}/api-module/auth/login`;

function mergeCookies(existing: string, addRaw: string): string {
  const jar: Record<string, string> = {};
  for (const part of existing.split(";").map((s) => s.trim()).filter(Boolean)) {
    const eq = part.indexOf("=");
    if (eq > 0) jar[part.slice(0, eq)] = part.slice(eq + 1);
  }
  if (addRaw) {
    const parts = addRaw.split(/,(?=\s*[A-Za-z0-9_\-]+=)/);
    for (const p of parts) {
      const seg = p.trim().split(";")[0];
      const eq = seg.indexOf("=");
      if (eq > 0) jar[seg.slice(0, eq)] = seg.slice(eq + 1);
    }
  }
  return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; ");
}

async function postFormData(
  url: string,
  fields: Record<string, string>,
  cookie: string,
) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "User-Agent": "Mozilla/5.0 K2CobBot/1.0",
      "Accept": "application/json, text/plain, */*",
      "X-Requested-With": "XMLHttpRequest",
      "Referer": `${IXC_HOST}/adm.php`,
      ...(cookie ? { "Cookie": cookie } : {}),
    },
    body: fd,
    redirect: "manual",
  });
  const setCookie = res.headers.get("set-cookie") || "";
  const newCookie = mergeCookies(cookie, setCookie);
  const text = await res.text().catch(() => "");
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* ignore */ }
  return { status: res.status, cookie: newCookie, json };
}

export interface AdminLoginResult {
  ok: boolean;
  cookie: string;
  error?: string;
}

export async function adminLogin(email: string, password: string): Promise<AdminLoginResult> {
  if (!email || !password) return { ok: false, cookie: "", error: "missing_credentials" };
  let cookie = "";
  try {
    const seed = await fetch(`${IXC_HOST}/adm.php`, {
      headers: { "User-Agent": "Mozilla/5.0 K2CobBot/1.0" },
      redirect: "manual",
    });
    cookie = mergeCookies("", seed.headers.get("set-cookie") || "");
  } catch { /* ignore */ }

  const step1 = await postFormData(LOGIN_URL, { email, forceSession: "1" }, cookie);
  cookie = step1.cookie;
  let step2 = await postFormData(LOGIN_URL, { password, forceSession: "1" }, cookie);
  cookie = step2.cookie;

  const sessionConflict = step2.json?.messages?.some?.((m: any) =>
    /sess(ã|a)o ativa/i.test(String(m?.body || "")),
  );
  if (sessionConflict) {
    const sessionConflictPayloads: Array<Record<string, string>> = [
      { forcaSessao: "1" },
      { encerrar_sessao: "1" },
      { forceSession: "1", forcaSessao: "1", encerrar_sessao: "1" },
    ];
    for (const extra of sessionConflictPayloads) {
      step2 = await postFormData(LOGIN_URL, { password, ...extra }, cookie);
      cookie = step2.cookie;
      const still = step2.json?.messages?.some?.((m: any) =>
        /sess(ã|a)o ativa/i.test(String(m?.body || "")),
      );
      if (!still) break;
    }
  }

  const ok = step2.json?.data?.type === "redirect" || !!step2.json?.goto;
  if (!ok) {
    return {
      ok: false,
      cookie,
      error: step2.json?.message || step2.json?.data?.type || `http_${step2.status}`,
    };
  }
  // "esquenta" a sessão acessando /adm.php
  try {
    const warm = await fetch(`${IXC_HOST}/adm.php`, {
      headers: { "Cookie": cookie, "User-Agent": "Mozilla/5.0 K2CobBot/1.0" },
      redirect: "manual",
    });
    const newRaw = warm.headers.get("set-cookie") || "";
    if (newRaw) cookie = mergeCookies(cookie, newRaw);
  } catch { /* ignore */ }
  return { ok: true, cookie };
}

export interface PixSessionResult {
  ok: boolean;
  code?: string;
  error?: string;
}

export async function fetchPixCodeViaSession(
  cookie: string,
  tituloId: string | number,
): Promise<PixSessionResult> {
  const id = String(tituloId ?? "").trim();
  if (!id) return { ok: false, error: "missing_titulo_id" };
  if (!cookie) return { ok: false, error: "missing_session_cookie" };

  const url = `${IXC_HOST}/aplicativo/cliente_contrato_rel_areceber/action/action.php?action=botaoAjax_31732&get_id=${encodeURIComponent(id)}`;
  const body = new URLSearchParams({
    action: "botaoAjax_31732",
    get_id: id,
    invoice_id: id,
  }).toString();

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Cookie": cookie,
      "User-Agent": "Mozilla/5.0 K2CobBot/1.0",
      "Accept": "application/json, text/javascript, */*; q=0.01",
      "X-Requested-With": "XMLHttpRequest",
      "Referer": `${IXC_HOST}/adm.php`,
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      "Origin": IXC_HOST,
    },
    body,
  });
  const txt = await res.text();
  let j: any = null;
  try { j = JSON.parse(txt); } catch { /* ignore */ }
  if (j?.type === "success" && typeof j.qrcode === "string" && j.qrcode.length > 0) {
    return { ok: true, code: j.qrcode };
  }
  return { ok: false, error: j?.message || j?.error || `http_${res.status}` };
}

// Helper: login + busca de PIX numa só chamada (login custa ~600ms).
// Use quando for um clique único / 1 título. Para lotes, faça o login uma
// vez e reuse o cookie.
export async function loginAndFetchPix(
  email: string,
  password: string,
  tituloId: string | number,
): Promise<PixSessionResult> {
  const login = await adminLogin(email, password);
  if (!login.ok) return { ok: false, error: `ixc_login:${login.error || "fail"}` };
  return fetchPixCodeViaSession(login.cookie, tituloId);
}
