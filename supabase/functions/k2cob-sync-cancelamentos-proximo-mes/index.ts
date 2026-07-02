// Lê as OS "Abordagem Inicial do Cancelamento" finalizadas no mês corrente no
// IXC e separa em dois grupos pelo diagnóstico:
//   - "Seguiu com cancelamento"  -> projetado_cancel do MÊS SEGUINTE
//   - "Cliente retido"           -> real_retido do MÊS SEGUINTE (mostrado como
//                                   "Retidos / Projetado" no card Projeção próximo mês)
// Cada OS é classificada por Gemini em { mudanca_endereco, insatisfacao, outros }.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const API_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") ?? "";
const LOVABLE_KEY = Deno.env.get("LOVABLE_API_KEY") ?? "";

const normalizeText = (value: unknown) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

async function ixcRequest(endpoint: string, payload: Record<string, unknown>, listAll = true): Promise<any> {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) {
    params.append(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(API_TOKEN)}`,
  };
  if (listAll) headers["ixcsoft"] = "listar";
  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(`${IXC_BASE_URL}/${endpoint}`, { method: "POST", headers, body: params.toString() });
      const text = await res.text();
      try { return JSON.parse(text); } catch {
        lastErr = new Error(`IXC ${endpoint} non-json (attempt ${attempt}): ${text.slice(0, 160)}`);
        console.warn(String(lastErr));
      }
    } catch (e) {
      lastErr = e;
      console.warn(`IXC ${endpoint} fetch failed (attempt ${attempt}):`, e);
    }
    if (attempt < 3) await new Promise((r) => setTimeout(r, 800 * attempt));
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

async function findAbordagemAssuntoId(): Promise<string[]> {
  const r = await ixcRequest("su_oss_assunto", {
    qtype: "id", query: "", oper: "=", session: "1",
    sortname: "id", sortorder: "asc", rp: "1000", page: "1", grid_param: "[]",
  });
  const rows = (r?.registros as any[]) ?? [];
  return rows
    .filter((a) => {
      const text = normalizeText([a.assunto, a.descricao, a.titulo].filter(Boolean).join(" "));
      return text.includes("abordagem") && text.includes("cancel");
    })
    .map((a) => String(a.id));
}

interface DiagBuckets { retidoIds: Set<string>; cancelIds: Set<string>; all: any[] }
async function findDiagnosticoBuckets(): Promise<DiagBuckets> {
  const retidoIds = new Set<string>();
  const cancelIds = new Set<string>();
  let all: any[] = [];
  for (const endpoint of ["su_diagnostico", "su_oss_diag"]) {
    try {
      const r = await ixcRequest(endpoint as any, {
        qtype: "id", query: "", oper: "=",
        sortname: "id", sortorder: "asc", rp: "500", page: "1", grid_param: "[]",
      });
      const rows = (r?.registros as any[]) ?? [];
      if (!rows.length) continue;
      all = rows;
      for (const d of rows) {
        const desc = normalizeText([d.descricao, d.diagnostico, d.titulo, d.nome].filter(Boolean).join(" "));
        if (!desc) continue;
        if (desc.includes("retid") && desc.includes("client")) retidoIds.add(String(d.id));
        else if (desc.includes("seguiu") && desc.includes("cancel")) cancelIds.add(String(d.id));
      }
      break;
    } catch (e) {
      console.warn(`findDiagnosticoBuckets ${endpoint} failed`, e);
    }
  }
  return { retidoIds, cancelIds, all };
}

function classifyDiagByText(text: string): "retido" | "cancel" | null {
  const t = normalizeText(text);
  if (!t) return null;
  if (t.includes("retid") && t.includes("client")) return "retido";
  if (t.includes("seguiu") && t.includes("cancel")) return "cancel";
  return null;
}

async function classifyDescriptions(items: { id: string; desc: string }[]): Promise<Record<string, "mudanca_endereco" | "insatisfacao" | "outros">> {
  const result: Record<string, any> = {};
  if (!items.length || !LOVABLE_KEY) {
    for (const it of items) result[it.id] = "outros";
    return result;
  }
  const CHUNK = 40;
  for (let i = 0; i < items.length; i += CHUNK) {
    const batch = items.slice(i, i + CHUNK);
    const prompt = `Você recebe uma lista de motivos que clientes citaram ao tentar cancelar. Classifique CADA item em UMA categoria conforme o motivo alegado:
- "mudanca_endereco": mudança de cidade/endereço/foi para região sem cobertura/vai morar em outro lugar.
- "insatisfacao": reclama de qualidade, lentidão, instabilidade, quedas, atendimento ruim, preço, comparou com concorrente, quer trocar.
- "outros": qualquer outra coisa (financeiro pessoal, faleceu, motivos pessoais, sem descrição, informações genéricas).

Responda APENAS um JSON no formato: {"c":[{"id":"<id>","cat":"mudanca_endereco|insatisfacao|outros"}]}

Itens:
${batch.map((b) => `id=${b.id} :: ${b.desc.replace(/\n+/g, " ").slice(0, 400)}`).join("\n")}`;

    try {
      const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Lovable-API-Key": LOVABLE_KEY },
        body: JSON.stringify({
          model: "google/gemini-2.5-flash",
          messages: [{ role: "user", content: prompt }],
          response_format: { type: "json_object" },
        }),
      });
      const j = await res.json();
      const raw = j?.choices?.[0]?.message?.content ?? "{}";
      let parsed: any = {};
      if (typeof raw === "string") {
        try { parsed = JSON.parse(raw); } catch {
          const m = raw.match(/\{[\s\S]*?"c"\s*:\s*\[[\s\S]*?\]\s*\}/);
          if (m) { try { parsed = JSON.parse(m[0]); } catch { parsed = {}; } }
        }
      } else parsed = raw;
      for (const it of (parsed?.c ?? []) as any[]) {
        const cat = ["mudanca_endereco", "insatisfacao", "outros"].includes(it?.cat) ? it.cat : "outros";
        result[String(it.id)] = cat;
      }
    } catch (e) {
      console.warn("classify batch failed", e);
    }
  }
  for (const it of items) if (!result[it.id]) result[it.id] = "outros";
  return result;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    if (!API_TOKEN) throw new Error("DEVLEM1_API_TOKEN ausente");
    const body = await req.json().catch(() => ({} as any));
    const debug = body?.debug === true;

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );

    const now = new Date();
    const anoAtual = now.getFullYear();
    const mesAtual = now.getMonth() + 1;
    const inicio = `${anoAtual}-${String(mesAtual).padStart(2, "0")}-01`;
    const fimDate = new Date(anoAtual, mesAtual, 0);
    const fim = `${fimDate.getFullYear()}-${String(fimDate.getMonth() + 1).padStart(2, "0")}-${String(fimDate.getDate()).padStart(2, "0")}`;
    const prox = new Date(anoAtual, mesAtual, 1);
    const anoProx = prox.getFullYear();
    const mesProx = prox.getMonth() + 1;

    const assuntoIds = await findAbordagemAssuntoId();
    if (!assuntoIds.length) throw new Error("Nenhum assunto 'Abordagem ... Cancelamento' encontrado no IXC");

    const chamados: any[] = [];
    for (const aid of assuntoIds) {
      const r = await ixcRequest("su_oss_chamado", {
        qtype: "su_oss_chamado.id_assunto",
        query: aid,
        oper: "=",
        page: "1",
        rp: "500",
        sortname: "su_oss_chamado.data_fechamento",
        sortorder: "desc",
        grid_param: JSON.stringify([
          { TB: "su_oss_chamado.status", OP: "=", P: "F" },
          { TB: "su_oss_chamado.data_fechamento", OP: ">=", P: `${inicio} 00:00:00` },
          { TB: "su_oss_chamado.data_fechamento", OP: "<=", P: `${fim} 23:59:59` },
        ]),
      });
      for (const row of (r?.registros as any[]) ?? []) chamados.push(row);
    }

    const { retidoIds, cancelIds, all: diagAll } = await findDiagnosticoBuckets();

    if (debug) {
      const sample = chamados.slice(0, 5).map((c) => ({
        id: c.id,
        id_su_diagnostico: c.id_su_diagnostico,
        diagnostico: c.diagnostico,
        descricao_diagnostico: c.descricao_diagnostico,
        descricao_finalizacao: c.descricao_finalizacao,
        keys: Object.keys(c),
      }));
      const diagIdCounts: Record<string, number> = {};
      for (const c of chamados) {
        const k = String(c.id_su_diagnostico ?? "null");
        diagIdCounts[k] = (diagIdCounts[k] ?? 0) + 1;
      }
      return new Response(JSON.stringify({
        ok: true,
        retidoIds: [...retidoIds],
        cancelIds: [...cancelIds],
        total_chamados: chamados.length,
        diagIdCounts,
        diagAll: diagAll.map((d: any) => ({ id: d.id, descricao: d.descricao, diagnostico: d.diagnostico, nome: d.nome, titulo: d.titulo })),
        sample,
      }, null, 2), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const bucketOf = (c: any): "retido" | "cancel" | null => {
      const idDiag = c.id_su_diagnostico ? String(c.id_su_diagnostico) : "";
      if (idDiag) {
        if (retidoIds.has(idDiag)) return "retido";
        if (cancelIds.has(idDiag)) return "cancel";
      }
      const textos = [c.diagnostico, c.descricao_diagnostico, c.mensagem, c.descricao_finalizacao].filter(Boolean).join(" ");
      return classifyDiagByText(textos);
    };

    const retido: any[] = [];
    const cancel: any[] = [];
    const outros: any[] = [];
    for (const c of chamados) {
      const b = bucketOf(c);
      if (b === "retido") retido.push(c);
      else if (b === "cancel") cancel.push(c);
      else outros.push(c);
    }

    const toClassify = (arr: any[]) => arr.map((c) => ({
      id: String(c.id),
      desc: [c.mensagem, c.descricao, c.observacao].filter(Boolean).join(" | "),
    }));

    // Cache por OS: só classifica via IA as ordens ainda desconhecidas.
    async function classifyCached(items: { id: string; desc: string }[], tipo: "cancel" | "retido") {
      if (!items.length) return {} as Record<string, string>;
      const ids = items.map((i) => i.id);
      const { data: cachedRows } = await supabase
        .from("k2cob_os_classificacao_cache")
        .select("os_id, classificacao")
        .eq("tipo", tipo)
        .in("os_id", ids);
      const cache: Record<string, string> = {};
      for (const r of (cachedRows ?? []) as any[]) cache[r.os_id] = r.classificacao;
      const novos = items.filter((p) => !cache[p.id]);
      const novosClasses = await classifyDescriptions(novos);
      if (Object.keys(novosClasses).length > 0) {
        const rows = Object.entries(novosClasses).map(([os_id, classificacao]) => ({
          os_id, tipo, classificacao, updated_at: new Date().toISOString(),
        }));
        await supabase.from("k2cob_os_classificacao_cache").upsert(rows, { onConflict: "os_id" });
      }
      return { ...cache, ...novosClasses };
    }

    const [classesCancel, classesRetido] = await Promise.all([
      classifyCached(toClassify(cancel), "cancel"),
      classifyCached(toClassify(retido), "retido"),
    ]);

    const contagensCancel = { mudanca_endereco: 0, insatisfacao: 0, outros: 0 } as Record<string, number>;
    for (const c of cancel) contagensCancel[classesCancel[String(c.id)] ?? "outros"] += 1;
    const contagensRetido = { mudanca_endereco: 0, insatisfacao: 0, outros: 0 } as Record<string, number>;
    for (const c of retido) contagensRetido[classesRetido[String(c.id)] ?? "outros"] += 1;


    const fontes = ["mudanca_endereco", "insatisfacao", "outros"] as const;
    for (const fonte of fontes) {
      const { data: existing } = await supabase
        .from("k2cob_projecoes_mensais")
        .select("id, projetado_retido, real_cancel")
        .eq("ano", anoProx)
        .eq("mes", mesProx)
        .eq("fonte", fonte)
        .maybeSingle();
      const payload: any = {
        ano: anoProx,
        mes: mesProx,
        fonte,
        projetado_cancel: contagensCancel[fonte] ?? 0,
        real_retido: contagensRetido[fonte] ?? 0,
        projetado_retido: existing?.projetado_retido ?? 0,
        real_cancel: existing?.real_cancel ?? 0,
      };
      if (existing?.id) {
        await supabase.from("k2cob_projecoes_mensais").update(payload).eq("id", existing.id);
      } else {
        await supabase.from("k2cob_projecoes_mensais").insert(payload);
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        janela: { inicio, fim },
        destino: { ano: anoProx, mes: mesProx },
        assunto_ids: assuntoIds,
        total_os_no_mes: chamados.length,
        total_cancel: cancel.length,
        total_retido: retido.length,
        total_outros_ignorados: outros.length,
        classificacao: {
          cancel: contagensCancel,
          retido: contagensRetido,
        },
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ ok: false, error: String((e as any)?.message ?? e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
