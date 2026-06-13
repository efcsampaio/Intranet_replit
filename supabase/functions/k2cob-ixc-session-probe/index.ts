// Probe: loga no IXC admin via /api-module/auth/login (FormData, 2 etapas:
// email -> senha), captura cookie IXC_Session e dispara o POST do botão
// "Copiar PIX" (botaoAjax_31732) para um tituloId. Retorna a resposta crua.
//
// Uso: POST { tituloId: "1830861" }  ou  GET ?tituloId=1830861

import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const IXC_HOST = "https://sistemak2.com.br";
const LOGIN_URL = `${IXC_HOST}/api-module/auth/login`;

function mergeCookies(existing: string, addRaw: string): string {
  const jar: Record<string, string> = {};
  for (const part of existing.split(";").map((s) => s.trim()).filter(Boolean)) {
    const eq = part.indexOf("=");
    if (eq > 0) jar[part.slice(0, eq)] = part.slice(eq + 1);
  }
  if (addRaw) {
    // split set-cookie agregado por ", " antes de name=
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
  return { status: res.status, cookie: newCookie, text, json };
}

async function adminLogin(email: string, password: string) {
  const attempts: any[] = [];
  let cookie = "";

  // Seed: GET /adm.php pra obter PHPSESSID inicial
  try {
    const seed = await fetch(`${IXC_HOST}/adm.php`, {
      method: "GET",
      headers: { "User-Agent": "Mozilla/5.0 K2CobBot/1.0" },
      redirect: "manual",
    });
    cookie = mergeCookies("", seed.headers.get("set-cookie") || "");
    attempts.push({ stage: "seed", status: seed.status, cookiePreview: cookie.slice(0, 100) });
  } catch (e) {
    attempts.push({ stage: "seed", error: (e as Error).message });
  }

  // Etapa 1: enviar email (com forceSession pra derrubar sessão anterior)
  const step1 = await postFormData(LOGIN_URL, { email, forceSession: "1" }, cookie);
  cookie = step1.cookie;
  attempts.push({
    stage: "email",
    status: step1.status,
    json: step1.json,
    textPreview: step1.json ? null : step1.text.slice(0, 400),
    cookiePreview: cookie.slice(0, 100),
  });

  // Etapa 2: enviar SÓ a senha (cookie carrega o estado do email)
  let step2 = await postFormData(
    LOGIN_URL,
    { password, forceSession: "1" },
    cookie,
  );
  cookie = step2.cookie;
  attempts.push({
    stage: "password",
    status: step2.status,
    json: step2.json,
    textPreview: step2.json ? null : step2.text.slice(0, 400),
    cookiePreview: cookie.slice(0, 100),
  });

  // Retry: se IXC reclamou de sessão ativa, tenta com nomes alternativos do
  // parâmetro de force (forcaSessao / encerrar_sessao / forcar)
  const sessionConflict = step2.json?.messages?.some?.((m: any) =>
    /sess(ã|a)o ativa/i.test(String(m?.body || "")),
  );
  if (sessionConflict) {
    for (const extra of [
      { forcaSessao: "1" },
      { encerrar_sessao: "1" },
      { forcar: "1" },
      { forceSession: "1", forcaSessao: "1", encerrar_sessao: "1" },
    ]) {
      step2 = await postFormData(LOGIN_URL, { password, ...extra }, cookie);
      cookie = step2.cookie;
      attempts.push({
        stage: `password_retry:${Object.keys(extra).join(",")}`,
        status: step2.status,
        json: step2.json,
        textPreview: step2.json ? null : step2.text.slice(0, 400),
      });
      const stillConflict = step2.json?.messages?.some?.((m: any) =>
        /sess(ã|a)o ativa/i.test(String(m?.body || "")),
      );
      if (!stillConflict) break;
    }
  }

  const ok = step2.json?.type === "success" ||
    step2.json?.data?.type === "success" ||
    step2.json?.data?.type === "redirect" ||
    step2.json?.success === true ||
    !!step2.json?.goto;
  const needs2FA = step2.json?.type === "token" || step2.json?.data?.type === "token";

  // Pós-login: GET /adm.php pra "aquecer" a sessão e pegar cookies adicionais
  if (ok) {
    try {
      const warm = await fetch(`${IXC_HOST}/adm.php`, {
        method: "GET",
        headers: {
          "Cookie": cookie,
          "User-Agent": "Mozilla/5.0 K2CobBot/1.0",
        },
        redirect: "manual",
      });
      const newRaw = warm.headers.get("set-cookie") || "";
      if (newRaw) cookie = mergeCookies(cookie, newRaw);
      attempts.push({ stage: "warm_adm", status: warm.status, cookiePreview: cookie.slice(0, 100) });

      // Validate session (igual ao que o frontend faz)
      const val = await fetch(
        `${IXC_HOST}/api-module/session/user/validate?tipo=time&isGenerateBatch=&_=${Date.now()}`,
        {
          method: "GET",
          headers: {
            "Cookie": cookie,
            "User-Agent": "Mozilla/5.0 K2CobBot/1.0",
            "X-Requested-With": "XMLHttpRequest",
            "Referer": `${IXC_HOST}/adm.php`,
          },
        },
      );
      const valText = await val.text().catch(() => "");
      attempts.push({ stage: "validate", status: val.status, body: valText.slice(0, 300) });
    } catch (e) {
      attempts.push({ stage: "warm", error: (e as Error).message });
    }
  }

  return { ok, needs2FA, cookie, attempts, finalJson: step2.json };
}



Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const user = Deno.env.get("IXC_ADMIN_USERNAME") || "";
    const pass = Deno.env.get("IXC_ADMIN_PASSWORD") || "";
    if (!user || !pass) {
      return new Response(
        JSON.stringify({ ok: false, error: "missing_ixc_admin_credentials" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    let tituloId = "";
    if (req.method === "GET") {
      tituloId = new URL(req.url).searchParams.get("tituloId") || "";
    } else {
      const j = await req.json().catch(() => ({}));
      tituloId = String(j.tituloId || "");
    }
    if (!tituloId) {
      return new Response(
        JSON.stringify({ ok: false, error: "missing_tituloId" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const login = await adminLogin(user, pass);
    if (!login.ok) {
      return new Response(
        JSON.stringify({
          ok: false,
          stage: "login",
          needs2FA: login.needs2FA,
          attempts: login.attempts,
        }, null, 2),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Pré-step: "selecionar" o título no aplicativo — IXC guarda o id na
    // sessão server-side e o botão usa isso depois. Tentamos várias rotas
    // comuns: form_alterar, index, grid_alterar_celula.
    const preSelectSteps: any[] = [];
    for (const url of [
      `${IXC_HOST}/aplicativo/cliente_contrato_rel_areceber/form_alterar.php?id=${encodeURIComponent(tituloId)}`,
      `${IXC_HOST}/aplicativo/cliente_contrato_rel_areceber/index.php?id=${encodeURIComponent(tituloId)}`,
    ]) {
      try {
        const r = await fetch(url, {
          method: "GET",
          headers: {
            "Cookie": login.cookie,
            "User-Agent": "Mozilla/5.0 K2CobBot/1.0",
            "X-Requested-With": "XMLHttpRequest",
            "Referer": `${IXC_HOST}/adm.php`,
          },
        });
        const t = await r.text();
        preSelectSteps.push({ url, status: r.status, len: t.length, preview: t.slice(0, 200) });
      } catch (e) {
        preSelectSteps.push({ url, error: (e as Error).message });
      }
    }

    const btnUrl = `${IXC_HOST}/aplicativo/cliente_contrato_rel_areceber/action/action.php?action=botaoAjax_31732&get_id=${encodeURIComponent(tituloId)}`;
    const btnBody = new URLSearchParams({
      id: tituloId,
      get_id: tituloId,
      "nReg[]": tituloId,
      "ids[]": tituloId,
      registros: tituloId,
    }).toString();
    const btnRes = await fetch(btnUrl, {
      method: "POST",
      headers: {
        "Cookie": login.cookie,
        "User-Agent": "Mozilla/5.0 K2CobBot/1.0",
        "Accept": "*/*",
        "X-Requested-With": "XMLHttpRequest",
        "Referer": `${IXC_HOST}/adm.php`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: btnBody,
    });
    const btnText = await btnRes.text();
    let btnJson: any = null;
    try { btnJson = JSON.parse(btnText); } catch { /* keep as text */ }

    return new Response(
      JSON.stringify({
        ok: true,
        loginJson: login.finalJson,
        loginAttempts: login.attempts,
        cookiePreview: login.cookie.slice(0, 160),
        preSelect: preSelectSteps,
        button: {
          url: btnUrl,
          status: btnRes.status,
          contentType: btnRes.headers.get("content-type"),
          json: btnJson,
          textPreview: btnJson ? null : btnText.slice(0, 1500),
        },
      }, null, 2),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );

  } catch (e) {
    return new Response(
      JSON.stringify({ ok: false, error: (e as Error).message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
