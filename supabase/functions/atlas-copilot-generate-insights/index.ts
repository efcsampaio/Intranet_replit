// atlas-copilot-generate-insights — motor de regras (sem IA).
// Sprint 4: linguagem humanizada, justificativas, motivo da confiança, variedade.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type Priority = "critica" | "alta" | "media" | "baixa";
type Category = "comercial" | "campanhas" | "financeiro" | "infraestrutura" | "expansao" | "churn" | "operacional" | "executivo";
type Impact = "receita_alta" | "receita_media" | "reducao_churn" | "economia_operacional" | "baixo";

interface Candidate {
  rule_key: string;
  categoria: Category;
  prioridade: Priority;
  impacto: Impact;
  confianca: number;
  titulo: string;
  descricao: string;
  modulo: string;
  entity_ref: Record<string, unknown>;
  acao_recomendada: unknown[];
  payload: Record<string, unknown>;
  expires_at?: string | null;
}

function priorityFrom(impacto: Impact, confianca: number): Priority {
  const iw = { receita_alta: 50, receita_media: 30, reducao_churn: 40, economia_operacional: 20, baixo: 5 }[impacto];
  const score = iw + confianca * 0.5;
  if (score >= 90) return "critica";
  if (score >= 65) return "alta";
  if (score >= 40) return "media";
  return "baixa";
}

// Botões humanizados reutilizáveis
const btnDispensar = { label: "Dispensar", kind: "dismiss" };
const btnExecutado = { label: "Executado", kind: "complete" };

async function ruleNapHighPotential(admin: any, tenantId: string): Promise<Candidate[]> {
  const { data: naps } = await admin
    .from("atlas_nap_score")
    .select("prefixo_nap, score, componentes")
    .order("score", { ascending: false })
    .limit(5);
  const out: Candidate[] = [];
  for (const n of naps ?? []) {
    const livres = Number((n.componentes as any)?.livres ?? 0);
    if (livres <= 0) continue;
    const score = Number(n.score ?? 0);
    if (score < 60) continue;
    const impacto: Impact = score >= 80 ? "receita_alta" : "receita_media";
    const conf = Math.min(95, 60 + Math.round(score / 3));
    const receitaEstimada = livres * 100; // R$ 100/porta como estimativa
    out.push({
      rule_key: `nap_high_potential:${n.prefixo_nap}`,
      categoria: "comercial", prioridade: priorityFrom(impacto, conf),
      impacto, confianca: conf,
      titulo: `Encontrei uma boa oportunidade para aumentar a ocupação na ${n.prefixo_nap}`,
      descricao: `Esta região tem ${livres} portas livres e um dos maiores scores comerciais da base. É um bom momento para uma campanha aqui.`,
      modulo: "radar",
      entity_ref: { type: "nap", id: n.prefixo_nap, label: n.prefixo_nap },
      acao_recomendada: [
        { label: "Ver esta NAP", kind: "open_url", target: `/atlas/radar-comercial?nap=${encodeURIComponent(n.prefixo_nap)}` },
        { label: "Criar campanha aqui", kind: "open_url", target: `/atlas/maestro?prefill_nap=${encodeURIComponent(n.prefixo_nap)}` },
        btnDispensar, btnExecutado,
      ],
      payload: {
        score, livres, componentes: n.componentes,
        justificativa: `Estou recomendando porque existem ${livres} portas livres e o score comercial (${score}) está entre os mais altos da região.`,
        resultado_esperado: `Até +R$ ${receitaEstimada.toLocaleString("pt-BR")}/mês em receita se metade das portas forem preenchidas.`,
        confianca_motivo: `Score comercial recente (${score}) combinado a ocupação com portas livres validadas nas últimas 24h.`,
      },
    });
  }
  return out;
}

async function ruleCampaignEfficiencyDrop(admin: any, tenantId: string): Promise<Candidate[]> {
  const { data: camps } = await admin
    .from("atlas_campaigns")
    .select("id, name, status, metrics_cache, updated_at")
    .in("status", ["running", "ready"]).limit(30);
  const out: Candidate[] = [];
  for (const c of camps ?? []) {
    const m: any = c.metrics_cache ?? {};
    const cur = Number(m.taxa_interacao ?? 0);
    const prev = Number(m.taxa_interacao_prev ?? m.baseline_interacao ?? cur);
    if (prev <= 0) continue;
    const delta = ((cur - prev) / prev) * 100;
    if (delta > -15) continue;
    const impacto: Impact = "receita_media";
    const conf = Math.min(90, 55 + Math.round(Math.abs(delta) / 2));
    const quedaAbs = Math.round(Math.abs(delta));
    out.push({
      rule_key: `campaign_drop:${c.id}`,
      categoria: "campanhas", prioridade: priorityFrom(impacto, conf),
      impacto, confianca: conf,
      titulo: `A campanha "${c.name}" está perdendo tração — vale reimpactar`,
      descricao: `A taxa de interação caiu ${quedaAbs}% em relação à semana anterior. Um novo template ou reimpacto pode recuperar a performance.`,
      modulo: "maestro",
      entity_ref: { type: "campaign", id: c.id, label: c.name },
      acao_recomendada: [
        { label: "Abrir campanha", kind: "open_url", target: `/atlas/maestro?campaign=${c.id}` },
        { label: "Trocar template", kind: "open_url", target: `/atlas/maestro?campaign=${c.id}&tab=template` },
        btnDispensar, btnExecutado,
      ],
      payload: {
        delta_pct: Math.round(delta), atual: cur, anterior: prev,
        justificativa: `A taxa de interação caiu ${quedaAbs}%, um sinal claro de fadiga da mensagem.`,
        resultado_esperado: `Recuperar até 60% da interação original com um novo template ou horário.`,
        confianca_motivo: `Baseado na comparação semana atual vs. baseline registrado no metrics_cache.`,
      },
    });
  }
  return out;
}

async function ruleRadarQueueStale(admin: any, tenantId: string): Promise<Candidate[]> {
  const { data: naps } = await admin
    .from("atlas_nap_score").select("prefixo_nap, score").order("score", { ascending: false }).limit(10);
  const cutoff = new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString();
  const out: Candidate[] = [];
  for (const n of naps ?? []) {
    const score = Number(n.score ?? 0);
    if (score < 70) continue;
    const { count } = await admin
      .from("atlas_campaigns")
      .select("id", { count: "exact", head: true })
      .eq("source_nap_id", n.prefixo_nap)
      .gte("created_at", cutoff);
    if ((count ?? 0) > 0) continue;
    const impacto: Impact = "receita_media";
    const conf = 70;
    out.push({
      rule_key: `queue_stale:${n.prefixo_nap}`,
      categoria: "operacional", prioridade: priorityFrom(impacto, conf),
      impacto, confianca: conf,
      titulo: `A ${n.prefixo_nap} está parada há mais de 14 dias — vale ativar`,
      descricao: `Score ${score} e nenhuma campanha criada nas últimas duas semanas. Esta NAP está madura para receber uma ação comercial.`,
      modulo: "radar",
      entity_ref: { type: "nap", id: n.prefixo_nap },
      acao_recomendada: [
        { label: "Ver esta NAP", kind: "open_url", target: `/atlas/radar-comercial?nap=${encodeURIComponent(n.prefixo_nap)}` },
        { label: "Criar campanha aqui", kind: "open_url", target: `/atlas/maestro?prefill_nap=${encodeURIComponent(n.prefixo_nap)}` },
        btnDispensar, btnExecutado,
      ],
      payload: {
        score,
        justificativa: `Score alto (${score}) e ausência de campanhas recentes indicam demanda represada.`,
        resultado_esperado: `Reativação da esteira comercial em uma região já madura para venda.`,
        confianca_motivo: `Score consolidado e ausência de campanhas ativas confirmadas na base.`,
      },
    });
  }
  return out;
}

async function ruleChurnRisk(admin: any, tenantId: string): Promise<Candidate[]> {
  const { count } = await admin
    .from("k2cob_contratos_alvo").select("id", { count: "exact", head: true }).eq("status", "alvo");
  const total = count ?? 0;
  if (total < 20) return [];
  const impacto: Impact = "reducao_churn";
  const conf = Math.min(90, 60 + Math.round(total / 20));
  return [{
    rule_key: `churn_risk:global`,
    categoria: "churn", prioridade: priorityFrom(impacto, conf),
    impacto, confianca: conf,
    titulo: `Atenção: ${total} clientes com risco elevado de cancelamento`,
    descricao: `A base de contratos alvo em cobrança cresceu. Uma ação de retenção agora pode preservar receita recorrente.`,
    modulo: "financeiro",
    entity_ref: { type: "collection", id: "contratos_alvo" },
    acao_recomendada: [
      { label: "Abrir Radar Financeiro", kind: "open_url", target: "/financeiro" },
      { label: "Criar campanha de retenção", kind: "open_url", target: "/atlas/maestro?source=retencao" },
      btnDispensar, btnExecutado,
    ],
    payload: {
      total,
      justificativa: `Foram identificados ${total} contratos em situação de risco na base de cobrança.`,
      resultado_esperado: `Reduzir cancelamentos previstos e preservar MRR já contratado.`,
      confianca_motivo: `Volume de contratos alvo consolidado diretamente em k2cob_contratos_alvo.`,
    },
  }];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const started = Date.now();
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const tenantId = (body?.tenant_id as string) || "k2";

    const errors: any[] = [];
    const all: Candidate[] = [];
    for (const [key, fn] of [
      ["nap_high_potential", ruleNapHighPotential],
      ["campaign_drop", ruleCampaignEfficiencyDrop],
      ["queue_stale", ruleRadarQueueStale],
      ["churn_risk", ruleChurnRisk],
    ] as const) {
      try { all.push(...(await fn(admin, tenantId))); }
      catch (e: any) { errors.push({ rule: key, error: e?.message ?? String(e) }); }
    }

    let generated = 0, updated = 0;
    const activeKeys: string[] = [];
    for (const c of all) {
      activeKeys.push(c.rule_key);
      const { data: existing } = await admin
        .from("atlas_insights").select("id, status").eq("tenant_id", tenantId).eq("rule_key", c.rule_key)
        .not("status", "in", "(concluido,ignorado,expirado)").maybeSingle();
      if (existing?.id) {
        await admin.from("atlas_insights").update({
          categoria: c.categoria, prioridade: c.prioridade, impacto: c.impacto, confianca: c.confianca,
          titulo: c.titulo, descricao: c.descricao, modulo: c.modulo, entity_ref: c.entity_ref,
          acao_recomendada: c.acao_recomendada, payload: c.payload, expires_at: c.expires_at ?? null,
        }).eq("id", existing.id);
        updated++;
      } else {
        const { error: iErr } = await admin.from("atlas_insights").insert({
          tenant_id: tenantId, categoria: c.categoria, prioridade: c.prioridade, impacto: c.impacto,
          confianca: c.confianca, titulo: c.titulo, descricao: c.descricao, modulo: c.modulo,
          origem: "rule_engine", rule_key: c.rule_key, entity_ref: c.entity_ref,
          acao_recomendada: c.acao_recomendada, payload: c.payload, expires_at: c.expires_at ?? null,
        });
        if (!iErr) generated++;
        else errors.push({ rule: c.rule_key, error: iErr.message });
      }
    }

    if (activeKeys.length > 0) {
      await admin.from("atlas_insights").update({ status: "expirado" })
        .eq("tenant_id", tenantId).eq("origem", "rule_engine")
        .not("rule_key", "in", `(${activeKeys.map((k) => `"${k}"`).join(",")})`)
        .in("status", ["novo", "visto"]);
    }

    const finished = new Date().toISOString();
    await admin.from("atlas_copilot_runs").insert({
      tenant_id: tenantId, run_type: "insights",
      finished_at: finished, insights_generated: generated, insights_updated: updated,
      errors, duration_ms: Date.now() - started,
    });

    return new Response(JSON.stringify({ generated, updated, errors }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
