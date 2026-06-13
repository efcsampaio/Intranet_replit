// Probe: loga no IXC com usuário/senha admin, captura cookie de sessão e
// dispara o POST do botão "Copiar PIX" (botaoAjax_31732) para um tituloId
// específico. Retorna a resposta crua para inspecionarmos o formato e
// então integrarmos no fetchPixForContract.
//
// Uso: POST { tituloId: "1830861" }
//   ou GET ?tituloId=1830861

import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const IXC_HOST = "https://sistemak2.com.br";

// Endpoints candidatos para login (tenta em ordem; o que devolver Set-Cookie
// com PHPSESSID + sucesso é o vencedor).
const LOGIN_PATHS = [
  "/aplicativo/login/exec.php",
  "/aplicativo/login.php",
  "/index.php",
  "/aplicativo/index.php",
];

// Possíveis nomes de campo (IXC variou ao longo das versões)
const USER_FIELDS = ["login", "usuario", "user", "username"];
const PASS_FIELDS = ["senha", "password", "pass"];

function parseSetCookie(headers: Headers): string {
  // Deno expõe Set-Cookie agregado em headers.get("set-cookie") como string
  // separada por vírgulas. Extraímos só `name=value` de cada cookie.
  const raw = headers.get("set-cookie") || "";
  if (!raw) return "";
  // split conservador por ", " seguido de um nome=valor
  const parts = raw.split(/,(?=\s*[A-Za-z0-9_\-]+=)/);
  const pairs: string[] = [];
  for (const p of parts) {
    const seg = p.trim().split(";")[0];
    if (seg && seg.includes("=")) pairs.push(seg);
  }
  return pairs.join("; ");
}

async function tryLogin(user: string, pass: string) {
  const attempts: any[] = [];
  for (const path of LOGIN_PATHS) {
    for (const uf of USER_FIELDS) {
      for (const pf of PASS_FIELDS) {
        const body = new URLSearchParams();
        body.append(uf, user);
        body.append(pf, pass);
        try {
          const res = await fetch(`${IXC_HOST}${path}`, {
            method: "POST",
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              "User-Agent": "Mozilla/5.0 K2CobBot/1.0",
              "Accept": "*/*",
            },
            body: body.toString(),
            redirect: "manual",
          });
          const cookie = parseSetCookie(res.headers);
          const text = await res.text().catch(() => "");
          const attempt = {
            path,
            userField: uf,
            passField: pf,
            status: res.status,
            location: res.headers.get("location"),
            cookie,
            bodyPreview: text.slice(0, 300),
          };
          attempts.push(attempt);
          if (cookie && /PHPSESSID|ixc/i.test(cookie)) {
            return { cookie, attempt, attempts };
          }
        } catch (e) {
          attempts.push({ path, userField: uf, passField: pf, error: (e as Error).message });
        }
      }
    }
  }
  return { cookie: "", attempt: null, attempts };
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

    // 1) login
    const login = await tryLogin(user, pass);
    if (!login.cookie) {
      return new Response(
        JSON.stringify({ ok: false, stage: "login", attempts: login.attempts }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // 2) dispara o botão
    const btnUrl = `${IXC_HOST}/aplicativo/cliente_contrato_rel_areceber/action/action.php?action=botaoAjax_31732&get_id=${encodeURIComponent(tituloId)}`;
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
      body: "",
    });
    const btnText = await btnRes.text();
    let btnJson: any = null;
    try { btnJson = JSON.parse(btnText); } catch { /* keep as text */ }

    return new Response(
      JSON.stringify({
        ok: true,
        loginAttemptWinner: login.attempt && {
          path: login.attempt.path,
          userField: login.attempt.userField,
          passField: login.attempt.passField,
          status: login.attempt.status,
        },
        cookiePreview: login.cookie.slice(0, 80),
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
