// Desbloqueio "especial" via sessão web do IXC.
// Fluxo (capturado no DevTools):
//   1) POST /aplicativo/cliente_contrato/action/action.php?action=botaoAjax_15464
//      body: id_contrato=<id>&nao_bloquear_ate=DD/MM/YYYY&nao_avisar_ate=
//   2) GET  /aplicativo/cliente_contrato/action/action.php
//          ?action=botaoAjax_27724&id=<id>&id_vd_contrato=<vd>&id_vd_contrato_antigo=<vd>
//
// POST body: { ixc_contrato_id: "58397", dias?: 1, id_vd_contrato?: 152 }
// - dias: quantos dias a partir de hoje (default 1 = D+1)
// - id_vd_contrato: opcional; se omitido, buscamos via webservice.

import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { adminLogin } from "../_shared/ixc-session.ts";

const IXC_HOST = "https://sistemak2.com.br";
const IXC_WS = `${IXC_HOST}/webservice/v1`;

function ddmmyyyy(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yy = d.getFullYear();
  return `${dd}/${mm}/${yy}`;
}

async function fetchIdVdContrato(id: string): Promise<string | null> {
  const token = Deno.env.get("DEVLEM1_API_TOKEN") || Deno.env.get("IXC_API_TOKEN") || "";
  if (!token) return null;
  try {
    const res = await fetch(`${IXC_WS}/cliente_contrato`, {
      method: "POST",
      headers: {
        "Authorization": `Basic ${btoa(token)}`,
        "Content-Type": "application/x-www-form-urlencoded",
        "ixcsoft": "listar",
      },
      body: new URLSearchParams({
        qtype: "cliente_contrato.id",
        query: id,
        oper: "=",
        page: "1",
        rp: "1",
      }).toString(),
    });
    const j = await res.json().catch(() => null);
    const row = j?.registros?.[0];
    const vd = row?.id_vd_contrato ?? row?.id_vd_contrato_atual ?? null;
    return vd ? String(vd) : null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));
    const id = String(body?.ixc_contrato_id ?? body?.id ?? "").trim();
    const dias = Math.max(1, Math.min(30, Number(body?.dias ?? 1)));
    let idVd = body?.id_vd_contrato ? String(body.id_vd_contrato) : "";

    if (!id) return json({ ok: false, error: "missing_ixc_contrato_id" }, 400);

    const user = Deno.env.get("IXC_ADMIN_USERNAME") || "";
    const pass = Deno.env.get("IXC_ADMIN_PASSWORD") || "";
    if (!user || !pass) return json({ ok: false, error: "missing_ixc_admin_credentials" }, 400);

    // Data D+N em TZ São Paulo
    const now = new Date();
    const spNow = new Date(now.toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
    spNow.setDate(spNow.getDate() + dias);
    const dataStr = ddmmyyyy(spNow);

    const login = await adminLogin(user, pass);
    if (!login.ok) return json({ ok: false, stage: "login", error: login.error }, 200);

    // Passo 0: "abrir/recuperar" o contrato na sessão (equivalente a clicar na linha na grid).
    // Sem isso, o IXC responde "status já Ativo" no botaoAjax_15464.
    const preselectUrl = `${IXC_HOST}/aplicativo/cliente_contrato/action/action.php?` +
      new URLSearchParams({ action: "recupera", id }).toString();
    const preselectBody = new URLSearchParams({ action: "recupera", id }).toString();
    const preselectRes = await fetch(preselectUrl, {
      method: "POST",
      headers: {
        "Cookie": login.cookie,
        "User-Agent": "Mozilla/5.0 K2CobBot/1.0",
        "Accept": "text/html, */*; q=0.01",
        "X-Requested-With": "XMLHttpRequest",
        "Referer": `${IXC_HOST}/adm.php`,
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "Origin": IXC_HOST,
      },
      body: preselectBody,
    });
    const preselectText = await preselectRes.text().catch(() => "");
    const preselectOk = preselectRes.ok && preselectText.length > 0;

    // Passo 1: salvar "não bloquear até"
    const step1Url = `${IXC_HOST}/aplicativo/cliente_contrato/action/action.php?action=botaoAjax_15464`;
    const step1Body = new URLSearchParams({
      id_contrato: id,
      nao_bloquear_ate: dataStr,
      nao_avisar_ate: "",
    }).toString();
    const step1Res = await fetch(step1Url, {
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
      body: step1Body,
    });
    const step1Text = await step1Res.text();
    let step1Json: any = null;
    try { step1Json = JSON.parse(step1Text); } catch { /* ignore */ }
    const step1Ok = step1Res.ok &&
      (step1Json?.type === "success" || /sucesso|salv|grav/i.test(step1Text));

    // Buscar id_vd_contrato se não veio
    if (!idVd) {
      idVd = (await fetchIdVdContrato(id)) || "";
    }

    let step2Json: any = null;
    let step2Text = "";
    let step2Status = 0;
    let step2Ok = false;
    if (idVd) {
      const step2Url = `${IXC_HOST}/aplicativo/cliente_contrato/action/action.php?` +
        new URLSearchParams({
          action: "botaoAjax_27724",
          id,
          id_vd_contrato: idVd,
          id_vd_contrato_antigo: idVd,
        }).toString();
      const step2Res = await fetch(step2Url, {
        method: "GET",
        headers: {
          "Cookie": login.cookie,
          "User-Agent": "Mozilla/5.0 K2CobBot/1.0",
          "Accept": "application/json, text/javascript, */*; q=0.01",
          "X-Requested-With": "XMLHttpRequest",
          "Referer": `${IXC_HOST}/adm.php`,
        },
      });
      step2Status = step2Res.status;
      step2Text = await step2Res.text();
      try { step2Json = JSON.parse(step2Text); } catch { /* ignore */ }
      step2Ok = step2Res.ok &&
        (step2Json?.type === "success" || /sucesso|liberad|desbloque/i.test(step2Text));
    }

    const ok = step1Ok && (idVd ? step2Ok : false);
    return json({
      ok,
      ixc_contrato_id: id,
      nao_bloquear_ate: dataStr,
      id_vd_contrato: idVd || null,
      preselect: { ok: preselectOk, status: preselectRes.status, len: preselectText.length },
      step1: {
        ok: step1Ok,
        status: step1Res.status,
        response: step1Json ?? step1Text.slice(0, 500),
      },
      step2: idVd
        ? { ok: step2Ok, status: step2Status, response: step2Json ?? step2Text.slice(0, 500) }
        : { skipped: true, reason: "missing_id_vd_contrato" },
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
