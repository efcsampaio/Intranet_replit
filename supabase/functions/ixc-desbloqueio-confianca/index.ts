// Aciona o botão "Desbloqueio de confiança" no painel IXC via sessão web
// (mesmas credenciais do IXC_ADMIN_USERNAME / IXC_ADMIN_PASSWORD usadas no
// fetchPixCodeViaSession). Endpoint web:
//   /aplicativo/cliente_contrato/action/action.php?action=botaoAjax_25262&get_id={id_contrato}
//
// POST { ixc_contrato_id: "59098" }  → { ok, response }
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { adminLogin } from "../_shared/ixc-session.ts";

const IXC_HOST = "https://sistemak2.com.br";
const BUTTON_ACTION = "botaoAjax_25262";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const user = Deno.env.get("IXC_ADMIN_USERNAME") || "";
    const pass = Deno.env.get("IXC_ADMIN_PASSWORD") || "";
    if (!user || !pass) {
      return json({ ok: false, error: "missing_ixc_admin_credentials" }, 400);
    }
    const body = await req.json().catch(() => ({}));
    const id = String(body?.ixc_contrato_id ?? "").trim();
    if (!id) return json({ ok: false, error: "missing_ixc_contrato_id" }, 400);

    const login = await adminLogin(user, pass);
    if (!login.ok) return json({ ok: false, stage: "login", error: login.error }, 502);

    const url = `${IXC_HOST}/aplicativo/cliente_contrato/action/action.php?action=${BUTTON_ACTION}&get_id=${encodeURIComponent(id)}`;
    const form = new URLSearchParams({
      action: BUTTON_ACTION,
      get_id: id,
      id_cliente_contrato: id,
    }).toString();

    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Cookie": login.cookie,
        "User-Agent": "Mozilla/5.0 K2CobBot/1.0",
        "Accept": "application/json, text/javascript, */*; q=0.01",
        "X-Requested-With": "XMLHttpRequest",
        "Referer": `${IXC_HOST}/adm.php`,
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "Origin": IXC_HOST,
      },
      body: form,
    });
    const text = await res.text();
    let parsed: any = null;
    try { parsed = JSON.parse(text); } catch { /* keep raw */ }

    const success = parsed?.type === "success" ||
      /sucesso|liberad|desbloque/i.test(String(parsed?.message || ""));

    return json({
      ok: success,
      status: res.status,
      response: parsed ?? text.slice(0, 1500),
    }, 200);
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 500);
  }
});

function json(data: unknown, status: number) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
