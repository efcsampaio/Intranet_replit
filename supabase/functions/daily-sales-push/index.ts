// Edge function: envia push diário com vendas e instalações do dia.
// Acionada via pg_cron 3x ao dia (13h, 17h, 21h Brasília).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY")!;
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY")!;
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") || "mailto:admin@k2network.com.br";
const DEVLEM1_API_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN")!;

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

const DEVLEM1_BASE_URL = "https://sistemak2.com.br/webservice/v1";

const normalizeIxcDate = (value: unknown): string | undefined => {
  if (!value) return undefined;
  const s = String(value).substring(0, 10);
  if (!s || s === "0000-00-00") return undefined;
  return s;
};

const gridParam = (filtros: Array<{ TB: string; OP: string; P: string }>) =>
  JSON.stringify(filtros);

async function ixcListar(
  endpoint: string,
  body: Record<string, string>,
): Promise<{ total: string | number; registros: Array<Record<string, unknown>> }> {
  const url = `${DEVLEM1_BASE_URL}${endpoint}`;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(body)) params.append(k, v);

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${btoa(DEVLEM1_API_TOKEN)}`,
      ixcsoft: "listar",
    },
    body: params.toString(),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`IXC ${endpoint} ${res.status}: ${text.substring(0, 200)}`);
  }
  return JSON.parse(text);
}

// Data "hoje" no fuso de Brasília (UTC-3)
function hojeBrasilia(): string {
  const now = new Date();
  // Convert to São Paulo time
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return fmt.format(now); // YYYY-MM-DD
}

async function buscarMetricasDoDia(): Promise<{ vendas: number; instalacoes: number; data: string }> {
  const hoje = hojeBrasilia();

  // Vendas do dia: atendimentos comerciais abertos hoje
  // Instalações do dia: contratos com data_ativacao = hoje
  // Para simplificar e ser rápido, buscamos contratos com data_ativacao = hoje
  // e atendimentos abertos hoje.

  // INSTALAÇÕES: cliente_contrato com data_ativacao = hoje
  let instalacoes = 0;
  try {
    const resInst = await ixcListar("/cliente_contrato", {
      qtype: "cliente_contrato.data_ativacao",
      query: hoje,
      oper: "=",
      page: "1",
      rp: "500",
      grid_param: gridParam([
        { TB: "cliente_contrato.data_ativacao", OP: "=", P: hoje },
      ]),
    });
    const regs = resInst.registros || [];
    instalacoes = regs.filter((c) => normalizeIxcDate(c.data_ativacao) === hoje).length;
  } catch (e) {
    console.error("[daily-sales-push] erro instalações", e);
  }

  // VENDAS: cliente_contrato criados hoje (data_inclusao)
  let vendas = 0;
  try {
    const resVendas = await ixcListar("/cliente_contrato", {
      qtype: "cliente_contrato.data",
      query: hoje,
      oper: "=",
      page: "1",
      rp: "500",
      grid_param: gridParam([
        { TB: "cliente_contrato.data", OP: ">=", P: `${hoje} 00:00:00` },
        { TB: "cliente_contrato.data", OP: "<=", P: `${hoje} 23:59:59` },
      ]),
    });
    const regs = resVendas.registros || [];
    vendas = regs.filter((c) => {
      const d = normalizeIxcDate(c.data);
      return d === hoje;
    }).length;
  } catch (e) {
    console.error("[daily-sales-push] erro vendas", e);
  }

  return { vendas, instalacoes, data: hoje };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // Busca métricas
    const { vendas, instalacoes, data } = await buscarMetricasDoDia();

    // Formata data BR
    const [y, m, d] = data.split("-");
    const dataBr = `${d}/${m}/${y}`;

    const title = "📊 Resumo do dia";
    const body = `Hoje ${dataBr}: ${vendas} venda${vendas === 1 ? "" : "s"} • ${instalacoes} instalação${instalacoes === 1 ? "" : "ões"}`;

    // Busca todos os subscribers
    const { data: subs, error: subsErr } = await supabase.from("push_subscriptions").select("*");
    if (subsErr) throw subsErr;

    const notification = JSON.stringify({
      title,
      body,
      level: "baixo",
      url: "/comercial",
      tag: "k2-daily-summary",
    });

    let sent = 0;
    let failed = 0;
    const staleEndpoints: string[] = [];

    await Promise.all(
      (subs || []).map(async (s: any) => {
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            notification,
          );
          sent++;
        } catch (err: any) {
          failed++;
          const reason = typeof err?.body === "string" ? err.body : JSON.stringify(err?.body ?? {});
          if (
            err?.statusCode === 404 ||
            err?.statusCode === 410 ||
            (err?.statusCode === 400 && reason.includes("VapidPkHashMismatch"))
          ) {
            staleEndpoints.push(s.endpoint);
          }
          console.warn("[daily-sales-push] falha", err?.statusCode, err?.body);
        }
      }),
    );

    if (staleEndpoints.length) {
      await supabase.from("push_subscriptions").delete().in("endpoint", staleEndpoints);
    }

    return new Response(
      JSON.stringify({ sent, failed, total: subs?.length || 0, vendas, instalacoes, data }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 },
    );
  } catch (err) {
    console.error("[daily-sales-push] error", err);
    return new Response(JSON.stringify({ error: String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
