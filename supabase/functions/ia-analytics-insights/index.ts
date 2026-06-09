// IA Analytics — Business Analytics
// Coleta cancelamentos recentes via ixc-query (list_churn) e pede ao Gemini
// para extrair padrões, similaridades e oportunidades.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY")!;

interface ChurnRow {
  contract_id: string;
  client_id: string;
  client_name: string;
  phone?: string;
  city?: string;
  old_plan?: string | null;
  old_value?: number | null;
  activation_date?: string | null;
  cancellation_date?: string | null;
  tenure_days?: number | null;
  cancellation_reason?: string | null;
  cancellation_description?: string | null;
  cancellation_category?: string;
  profile_name?: string | null;
}

async function callIxc(action: string, payload: Record<string, unknown>) {
  const r = await fetch(`${SUPABASE_URL}/functions/v1/ixc-query`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${SERVICE_KEY}`,
      apikey: SERVICE_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ action, ...payload }),
  });
  const j = await r.json();
  if (!r.ok || j.ok === false) throw new Error(j.error || `ixc-query HTTP ${r.status}`);
  return j;
}

function tenureBucket(d: number | null | undefined): string {
  if (d == null) return "Sem dado";
  if (d < 30) return "0-30 dias";
  if (d < 90) return "1-3 meses";
  if (d < 180) return "3-6 meses";
  if (d < 365) return "6-12 meses";
  if (d < 730) return "1-2 anos";
  if (d < 1825) return "2-5 anos";
  return "5+ anos";
}

function valueBucket(v: number | null | undefined): string {
  if (!v || v <= 0) return "Sem dado";
  if (v < 80) return "Até R$80";
  if (v < 120) return "R$80-120";
  if (v < 180) return "R$120-180";
  if (v < 250) return "R$180-250";
  return "R$250+";
}

function topN<T>(map: Map<string, T>, n: number, sortVal: (v: T) => number): Array<[string, T]> {
  return [...map.entries()].sort((a, b) => sortVal(b[1]) - sortVal(a[1])).slice(0, n);
}

function aggregate(churn: ChurnRow[]) {
  const byMotivo = new Map<string, number>();
  const byCity = new Map<string, number>();
  const byTenure = new Map<string, number>();
  const byValue = new Map<string, number>();
  const byPlan = new Map<string, number>();
  const byCategory = new Map<string, number>();
  const byProfile = new Map<string, number>();
  const byMonth = new Map<string, number>();

  let revenueLost = 0;
  let withValue = 0;
  let tenureSum = 0;
  let tenureCount = 0;

  for (const c of churn) {
    const motivo = c.cancellation_reason || "Sem motivo";
    byMotivo.set(motivo, (byMotivo.get(motivo) ?? 0) + 1);
    const city = c.city || "Sem cidade";
    byCity.set(city, (byCity.get(city) ?? 0) + 1);
    byTenure.set(tenureBucket(c.tenure_days), (byTenure.get(tenureBucket(c.tenure_days)) ?? 0) + 1);
    byValue.set(valueBucket(c.old_value), (byValue.get(valueBucket(c.old_value)) ?? 0) + 1);
    const plan = c.old_plan || "Sem plano";
    byPlan.set(plan, (byPlan.get(plan) ?? 0) + 1);
    const cat = c.cancellation_category === "I" ? "Inadimplência" : "Ativo";
    byCategory.set(cat, (byCategory.get(cat) ?? 0) + 1);
    const prof = c.profile_name || "Sem perfil";
    byProfile.set(prof, (byProfile.get(prof) ?? 0) + 1);
    if (c.cancellation_date) {
      const m = String(c.cancellation_date).slice(0, 7);
      byMonth.set(m, (byMonth.get(m) ?? 0) + 1);
    }
    if (c.old_value && c.old_value > 0) {
      revenueLost += c.old_value;
      withValue++;
    }
    if (c.tenure_days && c.tenure_days > 0) {
      tenureSum += c.tenure_days;
      tenureCount++;
    }
  }

  const toArr = (m: Map<string, number>) =>
    [...m.entries()].sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));

  return {
    totals: {
      total: churn.length,
      revenue_lost_monthly: Math.round(revenueLost * 100) / 100,
      avg_ticket: withValue ? Math.round((revenueLost / withValue) * 100) / 100 : 0,
      avg_tenure_days: tenureCount ? Math.round(tenureSum / tenureCount) : 0,
    },
    by_motivo: toArr(byMotivo),
    by_city: toArr(byCity).slice(0, 15),
    by_tenure: toArr(byTenure),
    by_value: toArr(byValue),
    by_plan: toArr(byPlan).slice(0, 15),
    by_category: toArr(byCategory),
    by_profile: toArr(byProfile),
    by_month: [...byMonth.entries()].sort().map(([label, value]) => ({ label, value })),
  };
}

async function analyzeWithGemini(stats: any, sample: ChurnRow[]): Promise<any> {
  const today = new Date().toISOString().slice(0, 10);
  const sys = `Você é um analista sênior de Business Intelligence da K2 Network, provedor de internet.
Hoje é ${today}. Analise os dados de CANCELAMENTOS e produza insights ACIONÁVEIS, surpreendentes e ESPECÍFICOS.

Não use frases genéricas como "melhorar atendimento". Cite NÚMEROS, CIDADES, PLANOS, TEMPO DE CASA, MOTIVOS específicos dos dados.
Busque correlações: tenure x motivo, cidade x motivo, valor x tenure, perfil x cidade.
Aponte alertas críticos (motivos crescentes, concentração geográfica, perfis recorrentes).
Seja direto, em português brasileiro, tom executivo.`;

  const body = {
    model: "google/gemini-2.5-pro",
    messages: [
      { role: "system", content: sys },
      {
        role: "user",
        content: `ESTATÍSTICAS AGREGADAS (cancelamentos):\n${JSON.stringify(stats, null, 2)}\n\nAMOSTRA (até 50 clientes cancelados):\n${JSON.stringify(sample.slice(0, 50), null, 2)}\n\nGere a análise chamando a tool report_insights.`,
      },
    ],
    tools: [{
      type: "function",
      function: {
        name: "report_insights",
        description: "Relatório de Business Intelligence sobre cancelamentos",
        parameters: {
          type: "object",
          properties: {
            executive_summary: { type: "string", description: "Resumo executivo de 2-3 frases, com números." },
            losing_where: {
              type: "array",
              description: "Onde estamos perdendo: top 3-5 pontos críticos com dados concretos.",
              items: {
                type: "object",
                properties: {
                  title: { type: "string" },
                  detail: { type: "string" },
                  severity: { type: "string", enum: ["alta", "media", "baixa"] },
                },
                required: ["title", "detail", "severity"],
              },
            },
            winning_where: {
              type: "array",
              description: "Onde estamos indo bem (segmentos com baixa rotatividade, perfis fiéis).",
              items: {
                type: "object",
                properties: { title: { type: "string" }, detail: { type: "string" } },
                required: ["title", "detail"],
              },
            },
            patterns: {
              type: "array",
              description: "Similaridades/padrões entre os clientes que cancelaram (ex: tenure curto + cidade X + motivo Y).",
              items: {
                type: "object",
                properties: {
                  pattern: { type: "string" },
                  evidence: { type: "string" },
                  affected_count: { type: "number" },
                },
                required: ["pattern", "evidence"],
              },
            },
            surprises: {
              type: "array",
              description: "Achados surpreendentes ou contraintuitivos.",
              items: { type: "string" },
            },
            actions: {
              type: "array",
              description: "Recomendações práticas e específicas, priorizadas.",
              items: {
                type: "object",
                properties: {
                  action: { type: "string" },
                  why: { type: "string" },
                  priority: { type: "string", enum: ["P0", "P1", "P2"] },
                },
                required: ["action", "why", "priority"],
              },
            },
            risk_score: {
              type: "number",
              description: "Score de risco geral 0-100 para o churn no período.",
            },
          },
          required: ["executive_summary", "losing_where", "patterns", "actions", "risk_score"],
        },
      },
    }],
    tool_choice: { type: "function", function: { name: "report_insights" } },
  };

  const resp = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!resp.ok) {
    const t = await resp.text();
    throw new Error(`Gemini ${resp.status}: ${t.slice(0, 300)}`);
  }
  const j = await resp.json();
  const args = j.choices?.[0]?.message?.tool_calls?.[0]?.function?.arguments;
  if (!args) throw new Error("Gemini não retornou insights");
  return JSON.parse(args);
}

const CACHE_TTL_MIN = 60;
const CACHE_KIND = "ia_analytics_insights";

async function readCache(window: number): Promise<any | null> {
  const r = await fetch(
    `${SUPABASE_URL}/rest/v1/dashboard_historico_cache?kind=eq.${CACHE_KIND}&period_key=eq.${window}d&select=payload,refreshed_at`,
    { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } },
  );
  if (!r.ok) return null;
  const rows = await r.json();
  const row = rows?.[0];
  if (!row) return null;
  const ageMin = (Date.now() - new Date(row.refreshed_at).getTime()) / 60000;
  return { payload: row.payload, ageMin };
}

// Fallback: qualquer cache existente (qualquer janela) quando IXC está fora do ar.
async function readAnyCache(): Promise<any | null> {
  const r = await fetch(
    `${SUPABASE_URL}/rest/v1/dashboard_historico_cache?kind=eq.${CACHE_KIND}&select=payload,period_key,refreshed_at&order=refreshed_at.desc&limit=1`,
    { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } },
  );
  if (!r.ok) return null;
  const rows = await r.json();
  const row = rows?.[0];
  if (!row) return null;
  const ageMin = (Date.now() - new Date(row.refreshed_at).getTime()) / 60000;
  return { payload: row.payload, ageMin, period_key: row.period_key };
}

function emptyPayload(window: number, reason: string) {
  return {
    ok: true,
    window_days: window,
    stats: {
      totals: { total: 0, revenue_lost_monthly: 0, avg_ticket: 0, avg_tenure_days: 0 },
      by_motivo: [], by_city: [], by_tenure: [], by_value: [],
      by_plan: [], by_category: [], by_profile: [], by_month: [],
    },
    insights: null,
    ai_error: reason,
    raw_count: 0,
    generated_at: new Date().toISOString(),
  };
}

async function writeCache(window: number, payload: any) {
  const today = new Date().toISOString().slice(0, 10);
  const start = new Date(Date.now() - window * 86400000).toISOString().slice(0, 10);
  const body = [{
    kind: CACHE_KIND,
    period_key: `${window}d`,
    start_date: start,
    end_date: today,
    payload,
    refreshed_at: new Date().toISOString(),
  }];
  await fetch(`${SUPABASE_URL}/rest/v1/dashboard_historico_cache?on_conflict=kind,period_key`, {
    method: "POST",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates",
    },
    body: JSON.stringify(body),
  }).catch((e) => console.error("writeCache error:", e));
}

async function buildFresh(window: number) {
  const ixc = await callIxc("list_churn", {
    days_back: window,
    exclude_inadimplencia: false,
    limit: 1000,
  });
  const churn: ChurnRow[] = Array.isArray(ixc.churn) ? ixc.churn : [];
  const stats = aggregate(churn);
  let insights: any = null;
  let aiError: string | null = null;
  try {
    insights = await analyzeWithGemini(stats, churn);
  } catch (e) {
    aiError = e instanceof Error ? e.message : String(e);
    console.error("Gemini insights error:", aiError);
  }
  return {
    ok: true,
    window_days: window,
    stats,
    insights,
    ai_error: aiError,
    raw_count: churn.length,
    generated_at: new Date().toISOString(),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const { days_back, force_refresh } = await req.json().catch(() => ({}));
    const window = Math.max(7, Math.min(Number(days_back ?? 60), 180));

    const cached = await readCache(window);

    // Cache fresco (< TTL): retorna direto.
    if (cached && !force_refresh && cached.ageMin < CACHE_TTL_MIN) {
      return new Response(
        JSON.stringify({ ...cached.payload, cache: { hit: true, age_min: Math.round(cached.ageMin) } }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Cache stale: devolve stale e atualiza em background (evita 504).
    if (cached && !force_refresh) {
      const refresh = (async () => {
        try {
          const fresh = await buildFresh(window);
          await writeCache(window, fresh);
        } catch (e) {
          console.error("background refresh error:", e);
        }
      })();
      // @ts-ignore EdgeRuntime global
      try { (globalThis as any).EdgeRuntime?.waitUntil?.(refresh); } catch {}
      return new Response(
        JSON.stringify({ ...cached.payload, cache: { hit: true, stale: true, age_min: Math.round(cached.ageMin), refreshing: true } }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Sem cache para esta janela (ou force): tenta rodar síncrono — mas nunca explode.
    try {
      const fresh = await buildFresh(window);
      await writeCache(window, fresh);
      return new Response(
        JSON.stringify({ ...fresh, cache: { hit: false } }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    } catch (buildErr) {
      const buildMsg = buildErr instanceof Error ? buildErr.message : String(buildErr);
      console.error("buildFresh falhou:", buildMsg);
      // Fallback 1: usar cache de qualquer outra janela.
      const any = await readAnyCache();
      if (any) {
        return new Response(
          JSON.stringify({
            ...any.payload,
            cache: { hit: true, stale: true, age_min: Math.round(any.ageMin), fallback_window: any.period_key },
            ai_error: `Não foi possível atualizar (${buildMsg}). Exibindo último snapshot disponível (${any.period_key}).`,
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      // Fallback 2: payload vazio — UI nunca quebra.
      return new Response(
        JSON.stringify({ ...emptyPayload(window, `IXC indisponível: ${buildMsg}`), cache: { hit: false } }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("ia-analytics-insights error:", msg);
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

