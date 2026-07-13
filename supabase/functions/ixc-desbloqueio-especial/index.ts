// Desbloqueio "especial" via sessão web do IXC.
//
// Fluxo real (capturado no DevTools ao clicar em "Salvar" no topo do contrato):
//   1) POST /aplicativo/cliente_contrato/action/action.php?action=edit&id=<id>
//      Content-Type: multipart/form-data
//      Body: TODO o formulário do contrato (dezenas de campos), com
//            `nao_bloquear_ate=DD/MM/YYYY` alterado.
//   2) GET  /aplicativo/cliente_contrato/action/action.php
//          ?action=botaoAjax_27724&id=<id>&id_vd_contrato=<vd>&id_vd_contrato_antigo=<vd>
//      (botão "Liberar Acesso")
//
// Para não precisar carregar o form HTML e parsear tudo, buscamos o registro
// pelo webservice v1 (/cliente_contrato), reenviamos todos os campos que o
// IXC devolve como multipart, sobrescrevendo apenas `nao_bloquear_ate`.
//
// POST body: { ixc_contrato_id: "58323", dias?: 1, id_vd_contrato?: 143 }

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

// Converte "YYYY-MM-DD" ou "YYYY-MM-DD HH:MM:SS" (formato do webservice) para
// o formato brasileiro esperado pelo form do painel ("DD/MM/YYYY" ou
// "DD/MM/YYYY HH:MM:SS"). Retorna string vazia se inválido/nulo.
function toBrDate(v: unknown): string {
  if (v == null) return "";
  const s = String(v).trim();
  if (!s || s === "0000-00-00" || s.startsWith("0000-00-00")) return "";
  // já pode vir em BR
  if (/^\d{2}\/\d{2}\/\d{4}/.test(s)) return s;
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}:\d{2}))?/);
  if (!m) return s;
  const [, y, mo, d, hms] = m;
  return hms ? `${d}/${mo}/${y} ${hms}` : `${d}/${mo}/${y}`;
}

// Campos que representam datas no cliente_contrato; usados para converter
// do formato do webservice (YYYY-MM-DD) para o formato do form (DD/MM/YYYY).
const DATE_FIELDS = new Set([
  "data", "data_assinatura", "data_ativacao", "data_renovacao", "pago_ate_data",
  "data_expiracao", "data_cadastro_sistema", "ultima_atualizacao",
  "data_inicial_suspensao", "data_final_suspensao", "data_acesso_desativado",
  "data_cancelamento", "data_negativacao", "data_desistencia",
  "dt_ult_bloq_auto", "dt_ult_bloq_manual", "dt_ult_desbloq_auto",
  "dt_ult_desbloq_manual", "dt_ult_finan_atraso", "dt_ult_des_bloq_conf",
  "dt_ult_liberacao_susp_parc", "dt_ult_ativacao", "dt_utl_negativacao",
  "dt_ult_desiste", "data_retomada_contrato", "nao_bloquear_ate",
  "nao_avisar_ate", "nao_susp_parc_ate",
]);

async function fetchContratoRow(id: string): Promise<Record<string, any> | null> {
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
    return (j?.registros?.[0] as Record<string, any>) || null;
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

    if (!id) return json({ ok: false, error: "missing_ixc_contrato_id" }, 400);

    const user = Deno.env.get("IXC_ADMIN_USERNAME") || "";
    const pass = Deno.env.get("IXC_ADMIN_PASSWORD") || "";
    if (!user || !pass) return json({ ok: false, error: "missing_ixc_admin_credentials" }, 400);

    // Data D+N em TZ São Paulo
    const now = new Date();
    const spNow = new Date(now.toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
    spNow.setDate(spNow.getDate() + dias);
    const dataStr = ddmmyyyy(spNow);

    // 1) Carregar todos os campos do contrato do webservice
    const row = await fetchContratoRow(id);
    if (!row) return json({ ok: false, error: "contrato_nao_encontrado", ixc_contrato_id: id }, 200);

    const idVdBody = body?.id_vd_contrato ? String(body.id_vd_contrato) : "";
    const idVd = idVdBody || String(row.id_vd_contrato ?? row.id_vd_contrato_atual ?? "");

    // 2) Login admin
    const login = await adminLogin(user, pass);
    if (!login.ok) return json({ ok: false, stage: "login", error: login.error }, 200);

    // 3) Preselect (equivale a clicar na linha na grid)
    const preselectRes = await fetch(
      `${IXC_HOST}/aplicativo/cliente_contrato/action/action.php?action=recupera&id=${id}`,
      {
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
        body: new URLSearchParams({ action: "recupera", id }).toString(),
      },
    );

    // 4) Salvar via action=edit — reenvia TODOS os campos como multipart,
    //    sobrescrevendo apenas `nao_bloquear_ate`.
    const fd = new FormData();
    for (const [k, v] of Object.entries(row)) {
      // "id" vai na querystring, não no body do form
      if (k === "id") continue;
      let val = v == null ? "" : String(v);
      if (DATE_FIELDS.has(k)) val = toBrDate(v);
      fd.append(k, val);
    }
    // Overrides essenciais
    fd.set("nao_bloquear_ate", dataStr);

    const editRes = await fetch(
      `${IXC_HOST}/aplicativo/cliente_contrato/action/action.php?action=edit&id=${id}`,
      {
        method: "POST",
        headers: {
          "Cookie": login.cookie,
          "User-Agent": "Mozilla/5.0 K2CobBot/1.0",
          "Accept": "text/html, */*; q=0.01",
          "X-Requested-With": "XMLHttpRequest",
          "Referer": `${IXC_HOST}/adm.php`,
          "Origin": IXC_HOST,
        },
        body: fd,
      },
    );
    const editText = await editRes.text();
    let editJson: any = null;
    try { editJson = JSON.parse(editText); } catch { /* pode ser HTML */ }
    const editOk = editRes.ok && (
      editJson?.type === "success" ||
      /sucesso|salv|grav/i.test(editText.slice(0, 2000))
    );

    // 5) Liberar acesso (botão "Liberar Acesso") — só faz sentido se tiver id_vd
    let step2Json: any = null;
    let step2Text = "";
    let step2Status = 0;
    let step2Ok = false;
    let step2Retried = false;
    if (idVd) {
      const runStep2 = async (cookie: string) => {
        const step2Url = `${IXC_HOST}/aplicativo/cliente_contrato/action/action.php?` +
          new URLSearchParams({
            action: "botaoAjax_27724",
            id,
            id_vd_contrato: idVd,
            id_vd_contrato_antigo: idVd,
          }).toString();
        const r = await fetch(step2Url, {
          method: "GET",
          headers: {
            "Cookie": cookie,
            "User-Agent": "Mozilla/5.0 K2CobBot/1.0",
            "Accept": "application/json, text/javascript, */*; q=0.01",
            "X-Requested-With": "XMLHttpRequest",
            "Referer": `${IXC_HOST}/adm.php`,
          },
        });
        const status = r.status;
        const text = await r.text();
        let jsonBody: any = null;
        try { jsonBody = JSON.parse(text); } catch { /* ignore */ }
        const ok = r.ok &&
          (jsonBody?.type === "success" || /sucesso|liberad|desbloque/i.test(text));
        return { ok, status, text, jsonBody };
      };

      let r = await runStep2(login.cookie);
      // Retry uma vez em caso de sessão expirada mid-flow ("Sua sessão foi finalizada").
      // Sintoma real observado hoje: edit=success, liberar_acesso responde
      // "Sua sessão foi finalizada, favor efetuar login novamente!" e a Isabela
      // acabava derivando para humano. Agora relogamos e tentamos de novo.
      const sessionExpired =
        r.jsonBody?.type === "error" &&
        /sess[ãa]o (foi )?finalizada|efetuar login novamente/i.test(
          String(r.jsonBody?.message || r.text),
        );
      if (!r.ok && sessionExpired) {
        step2Retried = true;
        const relogin = await adminLogin(user, pass);
        if (relogin.ok) {
          // reexecuta o edit também, pois a sessão nova pode invalidar o preselect
          const fd2 = new FormData();
          for (const [k, v] of Object.entries(row)) {
            if (k === "id") continue;
            let val = v == null ? "" : String(v);
            if (DATE_FIELDS.has(k)) val = toBrDate(v);
            fd2.append(k, val);
          }
          fd2.set("nao_bloquear_ate", dataStr);
          await fetch(
            `${IXC_HOST}/aplicativo/cliente_contrato/action/action.php?action=recupera&id=${id}`,
            {
              method: "POST",
              headers: {
                "Cookie": relogin.cookie,
                "User-Agent": "Mozilla/5.0 K2CobBot/1.0",
                "X-Requested-With": "XMLHttpRequest",
                "Referer": `${IXC_HOST}/adm.php`,
                "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
              },
              body: new URLSearchParams({ action: "recupera", id }).toString(),
            },
          ).catch(() => {});
          await fetch(
            `${IXC_HOST}/aplicativo/cliente_contrato/action/action.php?action=edit&id=${id}`,
            {
              method: "POST",
              headers: {
                "Cookie": relogin.cookie,
                "User-Agent": "Mozilla/5.0 K2CobBot/1.0",
                "X-Requested-With": "XMLHttpRequest",
                "Referer": `${IXC_HOST}/adm.php`,
              },
              body: fd2,
            },
          ).catch(() => {});
          r = await runStep2(relogin.cookie);
        }
      }
      step2Ok = r.ok;
      step2Status = r.status;
      step2Text = r.text;
      step2Json = r.jsonBody;
    }

    const ok = editOk && (idVd ? step2Ok : true);

    return json({
      ok,
      ixc_contrato_id: id,
      nao_bloquear_ate: dataStr,
      id_vd_contrato: idVd || null,
      preselect: { ok: preselectRes.ok, status: preselectRes.status },
      edit: {
        ok: editOk,
        status: editRes.status,
        response: editJson ?? editText.slice(0, 600),
      },
      liberar_acesso: idVd
        ? { ok: step2Ok, status: step2Status, retried: step2Retried, response: step2Json ?? step2Text.slice(0, 500) }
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
