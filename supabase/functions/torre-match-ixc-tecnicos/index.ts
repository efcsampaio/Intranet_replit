// Refaz o match dos veículos com a tabela `tecnico` do IXC (não `funcionarios`).
// As OS no IXC usam `id_tecnico` referenciando a tabela `tecnico`.
// Uso: GET /torre-match-ixc-tecnicos        → dry-run, mostra matches
//      GET /torre-match-ixc-tecnicos?apply=1 → aplica no torre_veiculos_mapeamento
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

async function ixcRequest(endpoint: string, payload: Record<string, unknown>) {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(IXC_TOKEN)}`,
    ixcsoft: "listar",
  };
  const params = new URLSearchParams();
  for (const [k, val] of Object.entries(payload)) {
    params.append(k, typeof val === "string" ? val : JSON.stringify(val));
  }
  const r = await fetch(`${IXC_BASE_URL}/${endpoint}`, { method: "POST", headers, body: params.toString() });
  const text = await r.text();
  try { return JSON.parse(text); } catch { throw new Error(`IXC ${endpoint} non-json: ${text.slice(0, 300)}`); }
}

const normalize = (s: string) =>
  (s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const url = new URL(req.url);
  const apply = url.searchParams.get("apply") === "1";
  const supa = createClient(SUPABASE_URL, SERVICE_ROLE);

  try {
    // 1) Lista veículos mapeados
    const { data: veiculos } = await supa
      .from("torre_veiculos_mapeamento")
      .select("id, vehicle_id, nome_tecnico, ixc_funcionario_id");

    // 2) Lista todos os técnicos do IXC (paginado)
    const techs: any[] = [];
    let page = 1;
    while (true) {
      const r = await ixcRequest("tecnico", {
        qtype: "tecnico.id",
        query: "",
        oper: ">",
        page: String(page),
        rp: "200",
        sortname: "tecnico.id",
        sortorder: "asc",
      });
      const list: any[] = Array.isArray(r?.registros) ? r.registros : [];
      techs.push(...list);
      if (list.length < 200) break;
      page += 1;
      if (page > 20) break;
    }

    const matches: any[] = [];
    for (const v of veiculos ?? []) {
      const nameOnly = String(v.nome_tecnico ?? "")
        .split(" - ")
        .slice(-1)[0] // pega "SERGIO MEIRELES" de "CMW-6A68 - MOBI - SERGIO MEIRELES"
        .trim();
      const tokens = normalize(nameOnly).split(" ").filter((t) => t.length >= 3);
      if (tokens.length === 0) {
        matches.push({ vehicle_id: v.vehicle_id, nome: v.nome_tecnico, status: "sem_nome" });
        continue;
      }
      const candidates = techs
        .map((t) => ({ id: String(t.id), nome: t.funcionario ?? t.nome ?? t.tecnico ?? "" }))
        .filter((t) => {
          const norm = normalize(t.nome);
          return tokens.every((tok) => norm.includes(tok));
        });
      if (candidates.length === 1) {
        matches.push({ vehicle_id: v.vehicle_id, nome: nameOnly, tecnico_id: candidates[0].id, tecnico_nome: candidates[0].nome, status: "match" });
      } else if (candidates.length > 1) {
        matches.push({ vehicle_id: v.vehicle_id, nome: nameOnly, candidatos: candidates, status: "ambiguo" });
      } else {
        matches.push({ vehicle_id: v.vehicle_id, nome: nameOnly, status: "sem_match" });
      }
    }

    let applied = 0;
    if (apply) {
      for (const m of matches) {
        if (m.status === "match") {
          const { error } = await supa
            .from("torre_veiculos_mapeamento")
            .update({ ixc_funcionario_id: m.tecnico_id })
            .eq("vehicle_id", m.vehicle_id);
          if (!error) applied += 1;
        }
      }
    }

    return new Response(JSON.stringify({ ok: true, total_tecnicos_ixc: techs.length, total_veiculos: veiculos?.length ?? 0, matches, applied }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
