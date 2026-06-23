// Casa nome_tecnico em torre_veiculos_mapeamento com funcionarios do IXC.
// Estratégia: lista todos os funcionários ativos, normaliza nomes (sem acento, upper),
// e busca o melhor match por tokens (todos os tokens do nome_tecnico devem aparecer).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";

async function ixcRequest(token: string, endpoint: string, payload: Record<string, unknown>) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) {
    params.append(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  const r = await fetch(`${IXC_BASE_URL}/${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Authorization: `Basic ${btoa(token)}`,
      ixcsoft: "listar",
    },
    body: params.toString(),
  });
  const txt = await r.text();
  return JSON.parse(txt);
}

function norm(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const API_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN")!;
  const supa = createClient(SUPABASE_URL, SERVICE_ROLE);

  try {
    const dryRun = new URL(req.url).searchParams.get("apply") !== "1";

    const { data: veiculos } = await supa
      .from("torre_veiculos_mapeamento")
      .select("id, vehicle_id, placa, nome_tecnico, ixc_funcionario_id");

    // Lista funcionários do IXC (paginado)
    const funcionarios: any[] = [];
    let page = 1;
    while (true) {
      const r = await ixcRequest(API_TOKEN, "funcionarios", {
        qtype: "funcionarios.ativo",
        query: "S",
        oper: "=",
        page: String(page),
        rp: "200",
        sortname: "funcionarios.id",
        sortorder: "asc",
      });
      const regs: any[] = Array.isArray(r?.registros) ? r.registros : [];
      funcionarios.push(...regs);
      if (regs.length < 200) break;
      page += 1;
      if (page > 25) break;
    }

    const indexed = funcionarios.map((f) => ({
      id: String(f.id),
      nome: String(f.funcionario ?? f.nome ?? ""),
      normalized: norm(String(f.funcionario ?? f.nome ?? "")),
    }));

    const matches: any[] = [];
    const ambiguous: any[] = [];
    const noMatch: any[] = [];

    for (const v of veiculos ?? []) {
      const nt = norm(v.nome_tecnico ?? "");
      if (!nt || /^RASTREADOR/.test(nt) || nt === "MANUTENCAO") {
        noMatch.push({ vehicle_id: v.vehicle_id, nome_tecnico: v.nome_tecnico, motivo: "nome genérico" });
        continue;
      }
      const tokens = nt.split(" ").filter((t) => t.length >= 3);
      const candidates = indexed.filter((f) => tokens.every((t) => f.normalized.includes(t)));
      if (candidates.length === 1) {
        matches.push({
          vehicle_id: v.vehicle_id,
          nome_tecnico: v.nome_tecnico,
          ixc_id: candidates[0].id,
          ixc_nome: candidates[0].nome,
        });
      } else if (candidates.length > 1) {
        ambiguous.push({
          vehicle_id: v.vehicle_id,
          nome_tecnico: v.nome_tecnico,
          candidatos: candidates.map((c) => ({ id: c.id, nome: c.nome })),
        });
      } else {
        noMatch.push({ vehicle_id: v.vehicle_id, nome_tecnico: v.nome_tecnico, motivo: "sem candidato" });
      }
    }

    if (!dryRun) {
      for (const m of matches) {
        await supa
          .from("torre_veiculos_mapeamento")
          .update({ ixc_funcionario_id: m.ixc_id })
          .eq("vehicle_id", m.vehicle_id);
      }
    }

    return new Response(
      JSON.stringify(
        {
          ok: true,
          dryRun,
          totalVeiculos: veiculos?.length ?? 0,
          totalFuncionariosIxc: funcionarios.length,
          casados: matches.length,
          ambiguos: ambiguous.length,
          semMatch: noMatch.length,
          matches,
          ambiguous,
          noMatch,
        },
        null,
        2,
      ),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, erro: (e as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
