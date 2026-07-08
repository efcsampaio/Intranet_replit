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
import { resolvePlanoAlvo } from "../_shared/renovacao-plano-map.ts";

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

// ============================================================================
// Admin UI session (cookie-based) — único caminho que aciona "Aguardando
// Assinatura" sem exigir taxa de ativação. Replica botaoAjax_23529 da UI.
// ============================================================================
const IXC_HOST = "https://sistemak2.com.br";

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

async function postLoginFD(fields: Record<string, string>, cookie: string) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const res = await fetch(`${IXC_HOST}/api-module/auth/login`, {
    method: "POST",
    headers: {
      "User-Agent": "Mozilla/5.0 K2RenovBot/1.0",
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
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, cookie: newCookie, json, text };
}

async function adminLogin(email: string, password: string) {
  let cookie = "";
  try {
    const seed = await fetch(`${IXC_HOST}/adm.php`, { method: "GET", redirect: "manual" });
    cookie = mergeCookies("", seed.headers.get("set-cookie") || "");
  } catch {}
  const s1 = await postLoginFD({ email, forceSession: "1" }, cookie);
  cookie = s1.cookie;
  let s2 = await postLoginFD({ password, forceSession: "1" }, cookie);
  cookie = s2.cookie;
  const sessionConflict = s2.json?.messages?.some?.((m: any) =>
    /sess(ã|a)o ativa/i.test(String(m?.body || "")),
  );
  if (sessionConflict) {
    for (const extra of [
      { forcaSessao: "1" }, { encerrar_sessao: "1" }, { forcar: "1" },
      { forceSession: "1", forcaSessao: "1", encerrar_sessao: "1" },
    ]) {
      s2 = await postLoginFD({ password, ...extra }, cookie);
      cookie = s2.cookie;
      const still = s2.json?.messages?.some?.((m: any) =>
        /sess(ã|a)o ativa/i.test(String(m?.body || "")),
      );
      if (!still) break;
    }
  }
  const ok = s2.json?.type === "success" || s2.json?.data?.type === "success" ||
    s2.json?.data?.type === "redirect" || s2.json?.success === true || !!s2.json?.goto;
  if (ok) {
    try {
      const warm = await fetch(`${IXC_HOST}/adm.php`, {
        method: "GET",
        headers: { "Cookie": cookie, "User-Agent": "Mozilla/5.0 K2RenovBot/1.0" },
        redirect: "manual",
      });
      const newRaw = warm.headers.get("set-cookie") || "";
      if (newRaw) cookie = mergeCookies(cookie, newRaw);
    } catch {}
  }
  return { ok, cookie, loginJson: s2.json };
}

async function acionarAguardandoAssinatura(adminUser: string, adminPass: string, contratoId: string) {
  const login = await adminLogin(adminUser, adminPass);
  if (!login.ok) return { ok: false, stage: "login", loginJson: login.loginJson };

  const url = `${IXC_HOST}/aplicativo/cliente_contrato/action/action.php?action=botaoAjax_23529`;
  const body = new URLSearchParams({ id_contrato: String(contratoId) }).toString();
  const r = await fetch(url, {
    method: "POST",
    headers: {
      "Cookie": login.cookie,
      "User-Agent": "Mozilla/5.0 K2RenovBot/1.0",
      "Accept": "application/json, text/javascript, */*; q=0.01",
      "X-Requested-With": "XMLHttpRequest",
      "Referer": `${IXC_HOST}/adm.php`,
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      "Origin": IXC_HOST,
    },
    body,
  });
  const txt = await r.text();
  let json: any = null;
  try { json = JSON.parse(txt); } catch {}
  const ok = r.status === 200 && (json?.type === "success" || json?.status_internet === "AA");
  return { ok, status: r.status, json, textPreview: json ? null : txt.slice(0, 600) };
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
    // Resolve plano_novo_id: preferência 1) explícito no body,
    // 2) auto-derivar do plano_nome + id_filial em contratos_renovacao,
    // 3) só cai em fallback com AVISO se nada mais funcionar (mailings de 200MB antigos).
    let planoNovoId = String(body.plano_novo_id || "").trim();
    let planoResolvido: any = null;
    if (!planoNovoId) {
      const { data: renovRow } = await admin
        .from("contratos_renovacao")
        .select("plano_nome, id_filial")
        .eq("ixc_contrato_id", contratoId)
        .maybeSingle();
      planoResolvido = resolvePlanoAlvo(renovRow?.plano_nome ?? null, renovRow?.id_filial ?? null);
      if (planoResolvido) {
        planoNovoId = planoResolvido.plano_novo_id;
        console.log("[ixc-prepare-contract] plano auto-derivado", contratoId, planoResolvido);
      } else {
        // Sem mapeamento — recusa em vez de arriscar rebaixar velocidade.
        const fallback = Deno.env.get("RENOVACAO_PLANO_NOVO_ID");
        if (fallback && String(body.allow_fallback) === "true") {
          planoNovoId = fallback;
          console.warn("[ixc-prepare-contract] usando fallback ENV", contratoId, planoNovoId, "plano_nome=", renovRow?.plano_nome, "filial=", renovRow?.id_filial);
        } else {
          return new Response(JSON.stringify({
            error: "plano_nao_mapeado",
            message: "Plano/filial deste contrato não está no mapa de upgrade. Passe plano_novo_id explicitamente ou atualize renovacao-plano-map.ts",
            ixc_contrato_id: contratoId,
            plano_nome: renovRow?.plano_nome ?? null,
            id_filial: renovRow?.id_filial ?? null,
          }), { status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }
      }
    }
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

    // 2.1) Acionar "Aguardando Assinatura" via UI admin (botão botaoAjax_23529).
    // O endpoint /webservice/v1 NÃO expõe essa ação — só a UI admin (cookie de sessão).
    // Login via /api-module/auth/login em 2 etapas (email, depois senha) e
    // POST em /aplicativo/cliente_contrato/action/action.php?action=botaoAjax_23529
    // com body "id_contrato={contratoId}". Resposta esperada:
    //   {"type":"success","status_internet":"AA",...}
    const adminUser = Deno.env.get("IXC_ADMIN_USERNAME") || "";
    const adminPass = Deno.env.get("IXC_ADMIN_PASSWORD") || "";
    let aaResult: any = { skipped: true, reason: "missing_admin_credentials" };

    if (adminUser && adminPass) {
      try {
        aaResult = await acionarAguardandoAssinatura(adminUser, adminPass, contratoId);
        if (!aaResult.ok) {
          console.error("[ixc-prepare-contract] aguardando_assinatura falhou", JSON.stringify(aaResult).slice(0, 800));
          return new Response(JSON.stringify({
            ok: false, error: "ixc_aa_failed", before, changes,
            put_status: putRes.status, aa: aaResult,
          }), { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }
        console.log("[ixc-prepare-contract] aguardando_assinatura ok contrato", contratoId);
      } catch (e: any) {
        console.error("[ixc-prepare-contract] aguardando_assinatura exception", e?.message || e);
        aaResult = { ok: false, error: e?.message || String(e) };
      }
    } else {
      console.warn("[ixc-prepare-contract] IXC_ADMIN_USERNAME/PASSWORD não configurados — pulando aguardando_assinatura");
    }

    // 3) Log em contratos_renovacao via observacoes (append) e raw_ixc.prepare_contract
    try {
      const { data: row } = await admin
        .from("contratos_renovacao")
        .select("id, observacoes, raw_ixc")
        .eq("ixc_contrato_id", contratoId)
        .maybeSingle();
      if (row?.id) {
        const stamp = new Date().toISOString();
        const note = `[${stamp.slice(0, 19).replace("T", " ")}] IXC preparado: plano ${before.id_vd_contrato} -> ${changes.id_vd_contrato}, modelo ${before.id_modelo} -> ${changes.id_modelo}, data_renovacao ${before.data_renovacao} -> ${changes.data_renovacao}; AA=${aaResult?.ok ? "ok" : "skip/fail"}`;
        const newObs = (row.observacoes ? row.observacoes + "\n" : "") + note;
        const rawNext = { ...(row.raw_ixc as any || {}), prepare_contract: { before, changes, aa: aaResult, applied_at: stamp } };
        await admin.from("contratos_renovacao").update({
          observacoes: newObs.slice(0, 4000),
          raw_ixc: rawNext,
          updated_at: stamp,
        }).eq("id", row.id);
      }
    } catch (e) {
      console.warn("[ixc-prepare-contract] log no DB falhou:", (e as any)?.message ?? e);
    }

    return new Response(JSON.stringify({
      ok: true, before, changes,
      put_status: putRes.status, put_body: putRes.body,
      aa: aaResult,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });

  } catch (e: any) {
    console.error("[ixc-prepare-contract]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
