// Edge function: envia push diário com vendas e instalações do dia.
// Usa a MESMA fonte dos cards do Dashboard Comercial (função comercial-dashboard)
// para garantir que o número enviado bate com o que aparece na tela.
// Acionada via pg_cron 3x ao dia (13h, 17h, 21h Brasília) ou manualmente para teste.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import webpush from "https://esm.sh/web-push@3.6.7?target=deno";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY")!;
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY")!;
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") || "mailto:admin@k2network.com.br";

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

// Data "hoje" no fuso de Brasília
function hojeBrasilia(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

// Primeiro dia do mês corrente (Brasília)
function primeiroDiaDoMes(hoje: string): string {
  return `${hoje.substring(0, 7)}-01`;
}

async function buscarMetricasDoDia(): Promise<{
  vendas: number;
  instalacoes: number;
  data: string;
}> {
  const hoje = hojeBrasilia();
  const inicioMes = primeiroDiaDoMes(hoje);

  // Chama a mesma função que alimenta os cards do dashboard.
  // Passamos período = mês atual; ela calcula vendasDoDiaCount e instalacoesDoDiaCount.
  const url = `${SUPABASE_URL}/functions/v1/comercial-dashboard`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      apikey: SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({
      startDate: inicioMes,
      endDate: hoje,
      rankingStartDate: inicioMes,
      rankingEndDate: hoje,
    }),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new Error(`comercial-dashboard ${res.status}: ${text.substring(0, 300)}`);
  }
  const json = JSON.parse(text);

  return {
    vendas: Number(json.vendasDoDiaCount ?? 0),
    instalacoes: Number(json.instalacoesDoDiaCount ?? 0),
    data: hoje,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // Permite forçar título customizado em teste manual
    let testMode = false;
    if (req.method === "POST") {
      try {
        const body = await req.json();
        testMode = Boolean(body?.test);
      } catch {
        // sem body, segue normal
      }
    }

    const { vendas, instalacoes, data } = await buscarMetricasDoDia();

    const [y, m, d] = data.split("-");
    const dataBr = `${d}/${m}/${y}`;

    const title = testMode ? "🧪 Teste — Resumo do dia" : "📊 Resumo do dia";
    const body =
      `Hoje ${dataBr}: ${vendas} venda${vendas === 1 ? "" : "s"} • ` +
      `${instalacoes} instalação${instalacoes === 1 ? "" : "ões"}`;

    const { data: subs, error: subsErr } = await supabase
      .from("push_subscriptions")
      .select("*");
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
          const reason =
            typeof err?.body === "string" ? err.body : JSON.stringify(err?.body ?? {});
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

    // Cópia aos masters inscritos no resumo diário de vendas (Financeiro)
    if (!testMode) {
      fetch(`${SUPABASE_URL}/functions/v1/notify-master`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        },
        body: JSON.stringify({
          kind: "financeiro_daily_sales",
          message:
            `📊 *Resumo do dia ${dataBr}*\n\n` +
            `Vendas: *${vendas}*\n` +
            `Instalações: *${instalacoes}*`,
          meta: { data, vendas, instalacoes },
        }),
      }).catch((e) => console.warn("notify-master financeiro_daily_sales failed:", e));
    }

    return new Response(
      JSON.stringify({
        sent,
        failed,
        total: subs?.length || 0,
        vendas,
        instalacoes,
        data,
        testMode,
      }),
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
