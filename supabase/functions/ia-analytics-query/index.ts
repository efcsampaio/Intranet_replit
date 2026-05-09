// IA Analytics — interpreta pergunta em linguagem natural via Gemini,
// chama ixc-query e retorna dados prontos para gráfico.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY")!;

type ChartType = "bar" | "line" | "pie" | "table" | "number";

interface Plan {
  intent: string;
  ixc_action: "list_churn" | "get_contracts" | "list_plans" | "find_client" | "get_tickets" | "list_late_payers" | "ping";
  filters: {
    date_from?: string | null;
    date_to?: string | null;
    days_back?: number | null;
    city?: string | null;
    status?: string | null;
    limit?: number | null;
    exclude_inadimplencia?: boolean | null;
  };
  chart_type: ChartType;
  group_by: "city" | "seller" | "date" | "reason" | "status" | "month" | "none";
  title: string;
  subtitle: string;
  x_axis_label: string;
  y_axis_label: string;
  value_format: "number" | "currency";
}

async function interpret(question: string, context?: string): Promise<Plan> {
  const today = new Date().toISOString().slice(0, 10);
  const sys = `Você é um assistente de analytics da K2 Network (provedor de internet).
Hoje é ${today}.
Interprete a pergunta e devolva o plano de execução chamando a tool plan_query.

Ações IXC disponíveis:
- list_churn: lista de cancelamentos (clientes que saíram). Use para perguntas sobre cancelamentos, churn, motivos de saída, clientes perdidos. Filtros: date_from, date_to (YYYY-MM-DD) ou days_back (número de dias). exclude_inadimplencia (true por padrão).
- get_contracts: contratos ativos / instalações. Use para perguntas sobre clientes ativos, instalações, contratos, base.
- list_plans: lista os planos comerciais disponíveis.
- get_tickets: tickets/chamados (precisa client_id, raramente útil aqui).
- list_late_payers: relatório financeiro de clientes que pagam/atrasam títulos com maior frequência. Use para perguntas sobre pagamentos em atraso, clientes que sempre atrasam, recorrência de atraso, financeiro abordar inadimplência ou atrasos. Não precisa client_id. Filtros: days_back, date_from, date_to, limit.
- ping: teste de saúde.

group_by: como agregar os dados.
- city: por cidade
- reason: por motivo de cancelamento (só faz sentido com list_churn)
- status: por status do contrato
- month: por mês (séries temporais)
- date: por dia
- none: total único (use com chart_type=number)

chart_type:
- "number" para um único valor (ex: "quantos cancelamentos esse mês")
- "pie" para distribuições por categoria com poucas fatias (até 8)
- "bar" para comparações por categoria
- "line" para séries temporais
- "table" para listagens detalhadas

Sempre responda chamando a tool. Use português nos títulos.`;

  const body = {
    model: "google/gemini-2.5-flash",
    messages: [
      { role: "system", content: sys },
      { role: "user", content: context ? `${context}\n\nPergunta: ${question}` : question },
    ],
    tools: [{
      type: "function",
      function: {
        name: "plan_query",
        description: "Define como executar a pergunta do usuário",
        parameters: {
          type: "object",
          properties: {
            intent: { type: "string" },
            ixc_action: { type: "string", enum: ["list_churn", "get_contracts", "list_plans", "find_client", "get_tickets", "list_late_payers", "ping"] },
            filters: {
              type: "object",
              properties: {
                date_from: { type: ["string", "null"] },
                date_to: { type: ["string", "null"] },
                days_back: { type: ["number", "null"] },
                city: { type: ["string", "null"] },
                status: { type: ["string", "null"] },
                limit: { type: ["number", "null"] },
                exclude_inadimplencia: { type: ["boolean", "null"] },
              },
            },
            chart_type: { type: "string", enum: ["bar", "line", "pie", "table", "number"] },
            group_by: { type: "string", enum: ["city", "seller", "date", "reason", "status", "month", "none"] },
            title: { type: "string" },
            subtitle: { type: "string" },
            x_axis_label: { type: "string" },
            y_axis_label: { type: "string" },
            value_format: { type: "string", enum: ["number", "currency"] },
          },
          required: ["intent", "ixc_action", "filters", "chart_type", "group_by", "title", "subtitle", "value_format"],
        },
      },
    }],
    tool_choice: { type: "function", function: { name: "plan_query" } },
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
  if (!args) throw new Error("Gemini não retornou plano");
  return JSON.parse(args) as Plan;
}

async function callIxc(action: string, payload: Record<string, unknown>) {
  const resp = await fetch(`${SUPABASE_URL}/functions/v1/ixc-query`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${SERVICE_KEY}`,
      apikey: SERVICE_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ action, ...payload }),
  });
  const text = await resp.text();
  let json: any;
  try { json = JSON.parse(text); } catch { throw new Error(`ixc-query non-json: ${text.slice(0, 200)}`); }
  if (!resp.ok || json.ok === false) throw new Error(json.error || `ixc-query HTTP ${resp.status}`);
  return json;
}

function normalizeQuestionPlan(question: string, plan: Plan): Plan {
  const q = question.toLowerCase();
  const filters = plan.filters ?? {};
  const isLatePayerReport = /(pag|pagamento|boleto|t[ií]tulo|financeiro|receb)/i.test(q)
    && /(atras|inadimpl|vencid|frequ[eê]ncia|frequente|sempre)/i.test(q);
  if (!isLatePayerReport) return plan;
  return {
    ...plan,
    ixc_action: "list_late_payers",
    chart_type: "table",
    group_by: "none",
    filters: { ...filters, days_back: filters.days_back ?? 90, limit: filters.limit ?? 50 },
    title: "Clientes com pagamentos em atraso recorrentes",
    subtitle: plan.subtitle || "Ranking dos clientes com maior frequência de atraso no período analisado.",
    x_axis_label: "Cliente",
    y_axis_label: "Títulos em atraso",
    value_format: "number",
  };
}

function directLatePayersPlan(question: string): Plan | null {
  const q = question.toLowerCase();
  const isLatePayerReport = /(pag|pagamento|boleto|t[ií]tulo|financeiro|receb)/i.test(q)
    && /(atras|inadimpl|vencid|frequ[eê]ncia|frequente|sempre)/i.test(q);
  if (!isLatePayerReport) return null;
  return normalizeQuestionPlan(question, { intent: "late_payers", ixc_action: "list_late_payers", filters: {}, chart_type: "table", group_by: "none", title: "", subtitle: "", x_axis_label: "", y_axis_label: "", value_format: "number" });
}

function pickRows(action: string, payload: any): any[] {
  if (Array.isArray(payload)) return payload;
  if (action === "list_churn") return payload.churn ?? [];
  if (action === "get_contracts") return payload.contracts ?? payload.registros ?? [];
  if (action === "list_plans") return payload.plans ?? payload.registros ?? [];
  if (action === "get_tickets") return payload.tickets ?? [];
  if (action === "list_late_payers") return payload.late_payers ?? [];
  return payload.registros ?? payload.data ?? [];
}

function monthKey(d: string | null | undefined): string | null {
  if (!d) return null;
  const m = String(d).match(/(\d{4})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}` : null;
}

function aggregate(rows: any[], group_by: string): Array<{ label: string; value: number }> {
  if (group_by === "none" || rows.length === 0) {
    return [{ label: "Total", value: rows.length }];
  }
  const counts = new Map<string, number>();
  for (const r of rows) {
    let key = "—";
    switch (group_by) {
      case "city":
        key = r.cidade ?? r.city ?? r.bairro ?? "—"; break;
      case "reason":
        key = r.motivo_cancelamento ?? r.motivo ?? r.reason ?? "Não informado"; break;
      case "status":
        key = r.status_contrato ?? r.status ?? "—"; break;
      case "seller":
        key = r.vendedor ?? r.id_vendedor ?? "—"; break;
      case "month":
        key = monthKey(r.data_cancelamento ?? r.data_ativacao ?? r.data) ?? "—"; break;
      case "date":
        key = String(r.data_cancelamento ?? r.data_ativacao ?? r.data ?? "—").slice(0, 10); break;
    }
    key = String(key || "—").trim() || "—";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 30);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const { question, context } = await req.json();
    if (!question || typeof question !== "string") {
      return new Response(JSON.stringify({ ok: false, error: "question requerido" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const plan = directLatePayersPlan(question) ?? normalizeQuestionPlan(question, await interpret(question, context));

    // Monta payload IXC
    const ixcPayload: Record<string, unknown> = {};
    if (plan.filters.date_from) ixcPayload.date_from = plan.filters.date_from;
    if (plan.filters.date_to) ixcPayload.date_to = plan.filters.date_to;
    if (plan.filters.days_back) ixcPayload.days_back = plan.filters.days_back;
    if (plan.filters.exclude_inadimplencia !== null && plan.filters.exclude_inadimplencia !== undefined) {
      ixcPayload.exclude_inadimplencia = plan.filters.exclude_inadimplencia;
    }
    ixcPayload.limit = plan.filters.limit ?? 500;

    const ixcResult = await callIxc(plan.ixc_action, ixcPayload);
    const rows = pickRows(plan.ixc_action, ixcResult);

    let data: Array<{ label: string; value: number; [k: string]: any }>;
    let total: number;

    if (plan.chart_type === "table") {
      data = rows.slice(0, 100).map((r: any) => ({
        label: r.cliente ?? r.nome ?? r.razao ?? r.razao_social ?? "—",
        value: Number(r.titulos_atrasados ?? r.atrasos ?? r.value ?? 1),
        ...r,
      }));
      total = rows.length;
    } else if (plan.chart_type === "number") {
      total = rows.length;
      data = [{ label: plan.title, value: total }];
    } else {
      data = aggregate(rows, plan.group_by);
      total = data.reduce((s, x) => s + x.value, 0);
    }

    return new Response(JSON.stringify({
      ok: true,
      plan,
      chart_config: {
        type: plan.chart_type,
        title: plan.title,
        subtitle: plan.subtitle,
        x_axis_label: plan.x_axis_label || "",
        y_axis_label: plan.y_axis_label || "",
        value_format: plan.value_format,
      },
      data,
      total,
      raw_count: rows.length,
    }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("ia-analytics-query error:", msg);
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
