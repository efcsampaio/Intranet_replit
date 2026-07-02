// Lê as OS "Abordagem Inicial do Cancelamento" finalizadas no mês corrente
// no IXC, filtra as que tiveram diagnóstico de cancelamento (cliente seguiu
// com o cancelamento / sem contato) e classifica a descrição em
// { mudanca_endereco, insatisfacao, outros } usando Gemini. O resultado é
// gravado como projetado_cancel do MÊS SEGUINTE em k2cob_projecoes_mensais.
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
  // O IXC tem retornado HTML/erro quando filtramos diretamente por
  // su_oss_assunto.assunto. Listar por id é o padrão estável já usado no app;
  // filtramos o texto localmente para evitar 500 transitório neste botão.
  const r = await ixcRequest("su_oss_assunto", {
    qtype: "id",
    query: "",
    oper: "=",
    session: "1",
    sortname: "id",
    sortorder: "asc",
    rp: "1000",
    page: "1",
    grid_param: "[]",
  });
  const rows = (r?.registros as any[]) ?? [];
  const ids = rows
    .filter((a) => {
      const text = normalizeText([a.assunto, a.descricao, a.titulo].filter(Boolean).join(" "));
      return text.includes("abordagem") && text.includes("cancel");
    })
    .map((a) => String(a.id));
  return ids;
}

async function findDiagnosticoRetidoIds(): Promise<Set<string>> {
  // Diagnósticos "Cliente retido" — usados para EXCLUIR da contagem de cancel.
  const r = await ixcRequest("su_oss_diag" as any, {
    qtype: "su_oss_diag.descricao",
    query: "retid",
    oper: "like",
    rp: "100",
    page: "1",
  }).catch(() => null);
  const rows = (r?.registros as any[]) ?? [];
  const ids = new Set<string>();
  for (const d of rows) {
    const desc = String(d.descricao ?? d.diagnostico ?? "").toLowerCase();
    if (/retid/.test(desc) && /client/.test(desc)) ids.add(String(d.id));
  }
  return ids;
}

function isDiagRetido(text: string): boolean {
  const t = text.toLowerCase();
  return /retid/.test(t) && /client/.test(t);
}

function _unused(text: string): boolean {
  const t = text.toLowerCase();
  return (
    (/seguiu/.test(t) && /cancel/.test(t)) ||
    (/sem contato/.test(t) && /(resposta|retorn)/.test(t))
  );
}

async function classifyDescriptions(items: { id: string; desc: string }[]): Promise<Record<string, "mudanca_endereco" | "insatisfacao" | "outros">> {
  const result: Record<string, any> = {};
  if (!items.length || !LOVABLE_KEY) return result;
  // Batches de 40
  const CHUNK = 40;
  for (let i = 0; i < items.length; i += CHUNK) {
    const batch = items.slice(i, i + CHUNK);
    const prompt = `Você recebe uma lista de motivos de cancelamento (texto livre em português). Classifique CADA item em UMA categoria:
- "mudanca_endereco": cliente mudou de cidade/endereço/foi para região sem cobertura.
- "insatisfacao": reclama de qualidade, lentidão, instabilidade, atendimento ruim, preço, quer trocar por concorrente.
- "outros": qualquer outra coisa (financeiro pessoal, faleceu, motivos pessoais, sem descrição, etc).

Responda APENAS um JSON no formato: {"c":[{"id":"<id>","cat":"mudanca_endereco|insatisfacao|outros"}]}

Itens:
${batch.map((b) => `id=${b.id} :: ${b.desc.replace(/\n+/g, " ").slice(0, 400)}`).join("\n")}`;

    try {
      const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Lovable-API-Key": LOVABLE_KEY,
        },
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
          // Extrai o primeiro objeto JSON válido
          const m = raw.match(/\{[\s\S]*?"c"\s*:\s*\[[\s\S]*?\]\s*\}/);
          if (m) { try { parsed = JSON.parse(m[0]); } catch { parsed = {}; } }
        }
      } else {
        parsed = raw;
      }
      for (const it of (parsed?.c ?? []) as any[]) {
        const cat = ["mudanca_endereco", "insatisfacao", "outros"].includes(it?.cat) ? it.cat : "outros";
        result[String(it.id)] = cat;
      }
    } catch (e) {
      console.warn("classify batch failed", e);
    }

  }
  // Fallback: qualquer item sem classificação vira "outros"
  for (const it of items) if (!result[it.id]) result[it.id] = "outros";
  return result;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    if (!API_TOKEN) throw new Error("DEVLEM1_API_TOKEN ausente");

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );

    // Mês corrente (janela das OS) e mês seguinte (destino da projeção)
    const now = new Date();
    const anoAtual = now.getFullYear();
    const mesAtual = now.getMonth() + 1;
    const inicio = `${anoAtual}-${String(mesAtual).padStart(2, "0")}-01`;
    const fimDate = new Date(anoAtual, mesAtual, 0);
    const fim = `${fimDate.getFullYear()}-${String(fimDate.getMonth() + 1).padStart(2, "0")}-${String(fimDate.getDate()).padStart(2, "0")}`;
    const prox = new Date(anoAtual, mesAtual, 1);
    const anoProx = prox.getFullYear();
    const mesProx = prox.getMonth() + 1;

    // 1) Descobre IDs de assunto "Abordagem Inicial do Cancelamento"
    const assuntoIds = await findAbordagemAssuntoId();
    if (!assuntoIds.length) throw new Error("Nenhum assunto 'Abordagem ... Cancelamento' encontrado no IXC");

    // 2) Puxa OS finalizadas no mês (status F) com esses assuntos
    // Nota: IXC aceita IN via CSV com qtype apropriado.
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

    // 3) Filtra por diagnóstico de cancelamento — inversão: qualquer OS
    // finalizada com assunto "Abordagem Inicial do Cancelamento" que NÃO
    // seja "Cliente retido" é considerada cancelamento efetivo.
    const diagRetidoIds = await findDiagnosticoRetidoIds().catch(() => new Set<string>());

    const filtrados = chamados.filter((c) => {
      const idDiag = c.id_diagnostico ? String(c.id_diagnostico) : "";
      const textos = [c.diagnostico, c.descricao_diagnostico, c.mensagem, c.descricao_finalizacao].filter(Boolean).join(" ");
      const isRetido = (idDiag && diagRetidoIds.has(idDiag)) || isDiagRetido(String(textos));
      return !isRetido;
    });

    // 4) Classifica via Gemini
    const paraClassificar = filtrados.map((c) => ({
      id: String(c.id),
      desc: [c.mensagem, c.descricao, c.observacao].filter(Boolean).join(" | "),
    }));
    const classes = await classifyDescriptions(paraClassificar);

    const contagens = { mudanca_endereco: 0, insatisfacao: 0, outros: 0 } as Record<string, number>;
    for (const it of paraClassificar) contagens[classes[it.id] ?? "outros"] += 1;

    // 5) Grava no k2cob_projecoes_mensais do mês seguinte (upsert por fonte)
    for (const [fonte, count] of Object.entries(contagens)) {
      const { data: existing } = await supabase
        .from("k2cob_projecoes_mensais")
        .select("id, real_cancel, real_retido, projetado_retido")
        .eq("ano", anoProx)
        .eq("mes", mesProx)
        .eq("fonte", fonte)
        .maybeSingle();
      const payload: any = {
        ano: anoProx,
        mes: mesProx,
        fonte,
        projetado_cancel: count,
        projetado_retido: existing?.projetado_retido ?? 0,
        real_cancel: existing?.real_cancel ?? 0,
        real_retido: existing?.real_retido ?? 0,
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
        total_os: filtrados.length,
        classificacao: contagens,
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
