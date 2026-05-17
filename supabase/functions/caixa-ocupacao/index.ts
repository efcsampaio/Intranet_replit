// Consulta ocupação de uma caixa NAP via IXC.
// Restrito durante desenvolvimento ao usuário edson@k2network.com.br.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE = "https://sistemak2.com.br/webservice/v1";
const CONCURRENCY = 4;
const ALLOWED_EMAIL = "edson@k2network.com.br";

async function ixcRequest(token: string, endpoint: string, payload: Record<string, unknown>) {
  const res = await fetch(`${IXC_BASE}/${endpoint}`, {
    method: "POST",
    headers: {
      "ixcsoft": "listar",
      "Authorization": `Basic ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`IXC ${endpoint} ${res.status}`);
  return await res.json();
}

async function ixcGet(token: string, endpoint: string) {
  const res = await fetch(`${IXC_BASE}/${endpoint}`, {
    method: "GET",
    headers: {
      "Authorization": `Basic ${token}`,
      "Content-Type": "application/json",
    },
  });
  if (!res.ok) throw new Error(`IXC GET ${endpoint} ${res.status}`);
  return await res.json();
}

function calcStatus(ativos: number, capacidade: number | null) {
  if (!capacidade || capacidade <= 0) {
    if (ativos >= 16) return { codigo: "critico", cor: "#dc2626", label: "Crítico", acionar_infra: true, percentual: null as number | null };
    if (ativos >= 8) return { codigo: "atencao", cor: "#f59e0b", label: "Atenção", acionar_infra: false, percentual: null as number | null };
    return { codigo: "livre", cor: "#16a34a", label: "Livre", acionar_infra: false, percentual: null as number | null };
  }
  const pct = (ativos / capacidade) * 100;
  const percentual = Math.round(pct * 100) / 100;
  if (pct >= 100) return { codigo: "critico", cor: "#dc2626", label: "Crítico (lotada)", acionar_infra: true, percentual };
  if (pct >= 85) return { codigo: "alto_risco", cor: "#ea580c", label: "Alto risco", acionar_infra: true, percentual };
  if (pct >= 70) return { codigo: "atencao", cor: "#f59e0b", label: "Atenção", acionar_infra: false, percentual };
  return { codigo: "livre", cor: "#16a34a", label: "Livre", acionar_infra: false, percentual };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN");
    if (!IXC_TOKEN) {
      return new Response(JSON.stringify({ error: "DEVLEM1_API_TOKEN missing" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- Auth: JWT + email restrito ----
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userClient = createClient(SUPABASE_URL, ANON, {
      global: { headers: { Authorization: authHeader } },
    });
    const token = authHeader.replace("Bearer ", "");
    const { data: claimsData, error: claimsErr } = await userClient.auth.getClaims(token);
    if (claimsErr || !claimsData?.claims) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const email = String(claimsData.claims.email || "").toLowerCase();
    if (email !== ALLOWED_EMAIL) {
      return new Response(JSON.stringify({ error: "Forbidden - feature em desenvolvimento" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- Input ----
    const body = await req.json().catch(() => ({}));
    const numeroCaixa = Number(body?.numero_caixa);
    const agendamentoId = body?.agendamento_id ? Number(body.agendamento_id) : null;
    if (!Number.isInteger(numeroCaixa) || numeroCaixa <= 0) {
      return new Response(JSON.stringify({ error: "numero_caixa inválido" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const prefixo = `CA_${numeroCaixa}`;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

    // ---- Caixa cadastro (auto-insert se não existir) ----
    let { data: caixaCadastro } = await admin
      .from("caixas_nap")
      .select("*")
      .eq("numero_caixa", numeroCaixa)
      .maybeSingle();

    if (!caixaCadastro) {
      const { data: inserted } = await admin
        .from("caixas_nap")
        .insert({ numero_caixa: numeroCaixa, prefixo_login: prefixo })
        .select()
        .single();
      caixaCadastro = inserted;
    }
    const capacidade: number | null = caixaCadastro?.capacidade_portas ?? null;

    // ---- IXC: lista logins PPPoE por prefixo ----
    const radResp = await ixcRequest(IXC_TOKEN, "radusuarios", {
      qtype: "radusuarios.login",
      query: prefixo,
      oper: "L",
      page: "1",
      rp: "500",
      sortname: "radusuarios.login",
      sortorder: "asc",
    });
    const todos: any[] = Array.isArray(radResp?.registros) ? radResp.registros : [];

    const ativos = todos.filter((r) => String(r?.ativo ?? "").toUpperCase() === "S");
    const inativosRaw = todos.filter((r) => String(r?.ativo ?? "").toUpperCase() === "N");

    // ---- Para cada inativo, busca contrato e verifica status_internet ----
    const inativosDetalhados: any[] = [];
    for (let i = 0; i < inativosRaw.length; i += CONCURRENCY) {
      const batch = inativosRaw.slice(i, i + CONCURRENCY);
      const enriched = await Promise.all(batch.map(async (rad) => {
        const idContrato = rad?.id_contrato ? String(rad.id_contrato).trim() : "";
        let statusInternet: string | null = null;
        let statusContrato: string | null = null;
        let dataCancelamento: string | null = null;
        let cancelado = false;
        if (idContrato) {
          try {
            const cr = await ixcGet(IXC_TOKEN, `cliente_contrato/${idContrato}`);
            statusInternet = String(cr?.status_internet ?? "").toUpperCase() || null;
            statusContrato = String(cr?.status ?? "").toUpperCase() || null;
            dataCancelamento = cr?.data_cancelamento || null;
            cancelado = statusInternet === "D";
          } catch (e) {
            console.error("[caixa-ocupacao] contrato erro", idContrato, e);
          }
        }
        return {
          id: rad?.id,
          id_cliente: rad?.id_cliente,
          id_contrato: idContrato,
          login: rad?.login,
          ativo: rad?.ativo,
          status_internet: statusInternet,
          status_contrato: statusContrato,
          data_cancelamento: dataCancelamento,
          cancelado_confirmado: cancelado,
        };
      }));
      inativosDetalhados.push(...enriched);
    }

    const listaAtivos = ativos.map((r) => ({
      id: r?.id,
      id_cliente: r?.id_cliente,
      id_contrato: r?.id_contrato,
      login: r?.login,
      ativo: r?.ativo,
      online: r?.online ?? null,
    }));

    const status = calcStatus(ativos.length, capacidade);

    // ---- Log ----
    await admin.from("caixas_consultas_log").insert({
      numero_caixa: numeroCaixa,
      agendamento_id: agendamentoId,
      clientes_ativos: ativos.length,
      clientes_inativos: inativosDetalhados.length,
      capacidade_portas: capacidade,
      percentual_ocupacao: status.percentual,
      status_ocupacao: status.codigo,
    });

    return new Response(JSON.stringify({
      numero_caixa: numeroCaixa,
      prefixo_login: prefixo,
      capacidade,
      clientes_ativos: ativos.length,
      clientes_inativos: inativosDetalhados.length,
      percentual: status.percentual,
      status: {
        codigo: status.codigo,
        cor: status.cor,
        label: status.label,
        acionar_infra: status.acionar_infra,
      },
      lista_ativos: listaAtivos,
      lista_inativos: inativosDetalhados,
      caixa_cadastro: caixaCadastro,
    }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[caixa-ocupacao]", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
