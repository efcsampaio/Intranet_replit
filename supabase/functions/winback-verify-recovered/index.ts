// Verifica na base do IXC se ex-clientes em campanha de winback voltaram a ter contrato ativo.
// Marca como recuperado (origem = 'ixc_verificado') quando um contrato ativo foi encontrado
// e sua data de ativação é posterior à data de cancelamento original.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE = "https://ixc.k2telecom.net.br/webservice/v1";
const CONCURRENCY = 4;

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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const IXC_TOKEN = Deno.env.get("IXC_API_TOKEN") || Deno.env.get("DEVLEM1_TOKEN");
    if (!IXC_TOKEN) {
      return new Response(JSON.stringify({ error: "IXC token missing" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

    const body = await req.json().catch(() => ({}));
    const limit = Math.min(Number(body.limit ?? 500), 1000);

    // Carrega campanhas Elis-acionadas que ainda não foram marcadas como recuperadas
    const { data: campaigns, error } = await admin
      .from("churn_campaigns")
      .select("id,ixc_client_id,cancellation_date,status_winback")
      .neq("status_winback", "recuperado")
      .neq("status_winback", "nao_acionado")
      .limit(limit);

    if (error) throw error;
    if (!campaigns || campaigns.length === 0) {
      return new Response(JSON.stringify({ ok: true, checked: 0, recovered: 0 }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200,
      });
    }

    let recovered = 0;
    const recoveredIds: string[] = [];

    for (let i = 0; i < campaigns.length; i += CONCURRENCY) {
      const batch = campaigns.slice(i, i + CONCURRENCY);
      await Promise.all(batch.map(async (c) => {
        const cid = String(c.ixc_client_id || "").trim();
        if (!cid) return;
        try {
          const r = await ixcRequest(IXC_TOKEN, "cliente_contrato", {
            qtype: "cliente_contrato.id_cliente",
            query: cid,
            oper: "=",
            page: "1",
            rp: "50",
            sortname: "cliente_contrato.id",
            sortorder: "desc",
          });
          const regs = Array.isArray(r?.registros) ? r.registros : [];
          const cancelTs = c.cancellation_date ? new Date(c.cancellation_date).getTime() : 0;
          // contrato com internet ativa cujo data_ativacao seja posterior ao cancelamento
          const reactivated = regs.find((row: any) => {
            const si = String(row.status_internet ?? "").toUpperCase().trim();
            if (!si || si === "D") return false;
            const at = row.data_ativacao ? new Date(row.data_ativacao).getTime() : 0;
            return cancelTs > 0 && at > 0 && at >= cancelTs;
          });
          if (reactivated) {
            const nowIso = new Date().toISOString();
            await admin.from("churn_campaigns").update({
              status_winback: "recuperado",
              status: "converted",
              recuperado_em: nowIso,
              recuperado_origem: "ixc_verificado",
              converted_at: nowIso,
            }).eq("id", c.id);
            recovered++;
            recoveredIds.push(c.id);
          }
        } catch (e) {
          console.error("[verify-recovered]", cid, e);
        }
      }));
    }

    return new Response(JSON.stringify({
      ok: true, checked: campaigns.length, recovered, recovered_ids: recoveredIds,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 });
  } catch (e) {
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
