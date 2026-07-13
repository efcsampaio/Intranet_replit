// k2cob-send-pending-pix: one-shot. Para cada conversa do piloto que está em
// "aguardando_pagamento", gera o PIX via login admin no IXC (botaoAjax_31732 do
// rel_areceber) e envia duas mensagens WhatsApp: um pedido de desculpas + o
// próprio código copia-e-cola. Atualiza cache em k2cob_contratos_alvo.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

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

async function postFormData(url: string, fields: Record<string, string>, cookie: string) {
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

async function adminLogin(email: string, password: string) {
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
    for (const extra of [
      { forcaSessao: "1" },
      { encerrar_sessao: "1" },
      { forceSession: "1", forcaSessao: "1", encerrar_sessao: "1" },
    ]) {
      step2 = await postFormData(LOGIN_URL, { password, ...extra }, cookie);
      cookie = step2.cookie;
      const still = step2.json?.messages?.some?.((m: any) =>
        /sess(ã|a)o ativa/i.test(String(m?.body || "")),
      );
      if (!still) break;
    }
  }
  const ok = step2.json?.data?.type === "redirect" || !!step2.json?.goto;
  if (ok) {
    try {
      const warm = await fetch(`${IXC_HOST}/adm.php`, {
        headers: { "Cookie": cookie, "User-Agent": "Mozilla/5.0 K2CobBot/1.0" },
        redirect: "manual",
      });
      const newRaw = warm.headers.get("set-cookie") || "";
      if (newRaw) cookie = mergeCookies(cookie, newRaw);
    } catch { /* ignore */ }
  }
  return { ok, cookie };
}

async function fetchPixCode(cookie: string, tituloId: string): Promise<{ ok: boolean; code?: string; error?: string }> {
  const url = `${IXC_HOST}/aplicativo/cliente_contrato_rel_areceber/action/action.php?action=botaoAjax_31732&get_id=${encodeURIComponent(tituloId)}`;
  const body = new URLSearchParams({
    action: "botaoAjax_31732",
    get_id: tituloId,
    invoice_id: tituloId,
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const ixcUser = Deno.env.get("IXC_ADMIN_USERNAME") || "";
    const ixcPass = Deno.env.get("IXC_ADMIN_PASSWORD") || "";
    if (!ixcUser || !ixcPass) {
      return new Response(JSON.stringify({ error: "missing_ixc_admin_credentials" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const auth = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: auth } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "unauthenticated" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", user.id);
    const allowed = (roles ?? []).some((r: any) =>
      ["admin", "cobranca", "supervisor"].includes(String(r.role)),
    );
    if (!allowed) {
      return new Response(JSON.stringify({ error: "forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const dryRun = !!body?.dry_run;
    const convIds: string[] = Array.isArray(body?.conversation_ids) ? body.conversation_ids : [];

    // 1) login IXC admin (uma vez só)
    const login = await adminLogin(ixcUser, ixcPass);
    if (!login.ok) {
      return new Response(JSON.stringify({ error: "ixc_login_failed" }), {
        status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 2) busca alvos: por conversation_ids explícito OU piloto em aguardando_pagamento
    let convQ = admin
      .from("k2cob_conversations")
      .select("id, phone, client_name, ixc_contract_id, status, origem");
    if (convIds.length) {
      convQ = convQ.in("id", convIds);
    } else {
      convQ = convQ
        .eq("origem", "disparo_template_auto_pilot")
        .eq("status", "aguardando_pagamento");
    }
    const { data: convs, error: qErr } = await convQ.order("created_at", { ascending: true });
    if (qErr) {
      return new Response(JSON.stringify({ error: "query_failed", details: qErr.message }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "whatsapp_cloud_not_configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results: any[] = [];
    for (const conv of convs ?? []) {
      const item: any = { conv_id: conv.id, phone: conv.phone, name: conv.client_name };
      // pega titulo do cache
      const { data: alvo } = await admin
        .from("k2cob_contratos_alvo")
        .select("id, pix_titulo_id")
        .eq("ixc_contract_id", conv.ixc_contract_id)
        .maybeSingle();
      const tituloId = alvo?.pix_titulo_id ? String(alvo.pix_titulo_id) : "";
      if (!tituloId) {
        item.skipped = "no_titulo_id";
        results.push(item);
        continue;
      }
      item.titulo_id = tituloId;

      let pix = await fetchPixCode(login.cookie, tituloId);
      // Reintento: outros jobs (auto-dispatch, prepare-pix) podem invalidar
      // a sessão admin no meio do loop. Se cair a sessão, reloga e tenta.
      let relogAttempts = 0;
      while (!pix.ok && /sess/i.test(String(pix.error || "")) && relogAttempts < 3) {
        relogAttempts++;
        const relog = await adminLogin(ixcUser, ixcPass);
        if (relog.ok) {
          login.cookie = relog.cookie;
          pix = await fetchPixCode(login.cookie, tituloId);
        } else {
          break;
        }
      }
      if (!pix.ok || !pix.code) {
        item.error = `pix_fetch:${pix.error}`;
        results.push(item);
        continue;
      }
      item.code_preview = pix.code.slice(0, 30) + "…";

      if (dryRun) {
        item.dry_run = true;
        results.push(item);
        continue;
      }

      const intro = "Perdão pela demora, segue o código pix solicitado abaixo:";
      const r1 = await sendText({ creds, phone: conv.phone, text: intro });
      if (!r1.ok) {
        item.error = `send_intro:${r1.response?.error?.message || r1.error || r1.status}`;
        results.push(item);
        continue;
      }
      await admin.from("k2cob_messages").insert({
        conversation_id: conv.id,
        direction: "outbound",
        body: intro,
        sent_by: user.id,
        wa_message_id: r1.messageId ?? null,
        wa_status: "sent",
      });

      // pequena pausa para preservar ordem na conversa
      await new Promise((r) => setTimeout(r, 350));

      const r2 = await sendText({ creds, phone: conv.phone, text: pix.code });
      if (!r2.ok) {
        item.error = `send_code:${r2.response?.error?.message || r2.error || r2.status}`;
        results.push(item);
        continue;
      }
      await admin.from("k2cob_messages").insert({
        conversation_id: conv.id,
        direction: "outbound",
        body: pix.code,
        sent_by: user.id,
        wa_message_id: r2.messageId ?? null,
        wa_status: "sent",
      });

      // atualiza last_message_at + cache do alvo
      const nowIso = new Date().toISOString();
      await admin
        .from("k2cob_conversations")
        .update({ last_message_at: nowIso, pix_titulo_id: tituloId })
        .eq("id", conv.id);
      if (alvo?.id) {
        await admin
          .from("k2cob_contratos_alvo")
          .update({
            pix_emv: pix.code,
            pix_cached_at: nowIso,
            pix_last_error: null,
          })
          .eq("id", alvo.id);
      }

      item.sent = true;
      results.push(item);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        total: results.length,
        sent: results.filter((r) => r.sent).length,
        errors: results.filter((r) => r.error || r.skipped).length,
        results,
      }, null, 2),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(JSON.stringify({ error: "internal", details: String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
