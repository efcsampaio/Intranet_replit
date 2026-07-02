// k2cob-check-contract-paid: para uma lista de conversation_ids em atendimento,
// consulta o IXC e verifica se o contrato vinculado ainda possui títulos em
// aberto vencidos (status='A' e data_vencimento <= hoje). Quando o total
// some, marca `payment_confirmed_at` na conversa e zera valor_em_aberto na
// carteira-alvo. Retorna a lista de conversas que foram detectadas como
// quitadas nesta chamada.
//
// Body: { conversation_ids: string[] }
// Resposta: { ok, paid: [{ conversation_id, ixc_contract_id, valor_aberto, paid_at }] }
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { notifyAdminsPush } from "../_shared/notify-admins-push.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";

const toNum = (v: unknown): number => {
  if (v === null || v === undefined || v === "") return 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  let s = String(v).trim();
  if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else if (s.includes(",")) s = s.replace(",", ".");
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
};

const saoPauloToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

async function fetchAbertoForContract(
  apiToken: string,
  contractId: string,
): Promise<{ valor: number; titulos: number }> {
  const today = saoPauloToday();
  const grid = JSON.stringify([
    { TB: "fn_areceber.id_contrato", OP: "=", P: String(contractId) },
    { TB: "fn_areceber.status", OP: "=", P: "A" },
    { TB: "fn_areceber.data_vencimento", OP: "<=", P: today },
  ]);
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(apiToken)}`,
    ixcsoft: "listar",
  };
  const body = new URLSearchParams({
    qtype: "fn_areceber.id_contrato",
    query: String(contractId),
    oper: "=",
    page: "1",
    rp: "200",
    sortname: "fn_areceber.data_vencimento",
    sortorder: "asc",
    grid_param: grid,
  });
  const res = await fetch(`${IXC_BASE_URL}/fn_areceber`, {
    method: "POST",
    headers,
    body: body.toString(),
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { throw new Error("ixc non-json"); }
  const reg: any[] = Array.isArray(json?.registros) ? json.registros : [];
  let valor = 0;
  let titulos = 0;
  for (const r of reg) {
    valor += toNum(r.valor_aberto) || toNum(r.valor) || toNum(r.valor_total) || toNum(r.saldo);
    titulos += 1;
  }
  return { valor, titulos };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS")
    return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const IXC_TOKEN =
      Deno.env.get("IXC_API_TOKEN") || Deno.env.get("DEVLEM1_API_TOKEN") || "";

    const authHeader = req.headers.get("Authorization") ?? "";
    const bearer = authHeader.replace(/^Bearer\s+/i, "");
    // Permite chamadas internas (cron sweep) via service_role, sem exigir user.
    const isServiceRole = !!bearer && bearer === SERVICE_ROLE;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    if (!isServiceRole) {
      const userClient = createClient(SUPABASE_URL, ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: { user } } = await userClient.auth.getUser();
      if (!user) {
        return new Response(JSON.stringify({ error: "unauthenticated" }), {
          status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { data: roles } = await admin
        .from("user_roles").select("role").eq("user_id", user.id);
      const allowed = (roles ?? []).some((r: any) =>
        ["admin", "cobranca", "supervisor"].includes(String(r.role)),
      );
      if (!allowed) {
        return new Response(JSON.stringify({ error: "forbidden" }), {
          status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    if (!IXC_TOKEN) {
      return new Response(JSON.stringify({ error: "missing_ixc_token" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const ids: string[] = Array.isArray(body?.conversation_ids)
      ? body.conversation_ids.map((s: any) => String(s)).filter(Boolean)
      : [];
    if (!ids.length) {
      return new Response(JSON.stringify({ ok: true, paid: [] }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: convs } = await admin
      .from("k2cob_conversations")
      .select("id, status, ixc_contract_id, payment_confirmed_at, phone, client_name, assigned_to")
      .in("id", ids);

    const list = (convs as any[]) ?? [];
    const paid: any[] = [];
    const nowIso = new Date().toISOString();

    // concorrência limitada
    const CONC = 5;
    let cursor = 0;
    async function worker() {
      while (cursor < list.length) {
        const idx = cursor++;
        const c = list[idx];
        if (!c?.ixc_contract_id) continue;
        if (c.payment_confirmed_at) continue;
        try {
          const aberto = await fetchAbertoForContract(IXC_TOKEN, String(c.ixc_contract_id));
          // Atualiza carteira-alvo (best effort)
          await admin
            .from("k2cob_contratos_alvo")
            .update({
              valor_em_aberto: aberto.valor,
              titulos_em_aberto: aberto.titulos,
              snapshot_em: nowIso,
            })
            .eq("ixc_contract_id", String(c.ixc_contract_id));
          if (aberto.titulos === 0 || aberto.valor <= 0) {
            // Mudança real: dispara realtime (raro)
            const updates: Record<string, unknown> = {
              payment_confirmed_at: nowIso,
            };
            // Auto-encerramento: cliente pagou e não há agente humano
            // vinculado (se houvesse dúvida, o bot teria escalado).
            const canAutoClose = !c.assigned_to && c.status !== "encerrada";
            if (canAutoClose) {
              updates.status = "encerrada";
              updates.outcome = "sucesso";
              updates.closed_at = nowIso;
              updates.closing_note = "Encerramento automático — pagamento confirmado";
            }
            await admin
              .from("k2cob_conversations")
              .update(updates)
              .eq("id", c.id);
            if (canAutoClose) {
              await admin.from("k2cob_conversation_events").insert({
                conversation_id: c.id,
                event_type: "encerrado",
                note: "auto: pagamento confirmado [sucesso]",
              });
            }
            paid.push({
              conversation_id: c.id,
              ixc_contract_id: c.ixc_contract_id,
              valor_aberto: aberto.valor,
              paid_at: nowIso,
              auto_closed: canAutoClose,
            });
            // Push individual de "Boleto pago" desativado — agora o resumo
            // horário (k2cob-hourly-summary) consolida pagamentos e envios de PIX.
          }

          // Telemetria de checagem vai p/ tabela separada (fora do realtime)
          // tanto quando pago quanto quando não pago
          await admin
            .from("k2cob_payment_checks")
            .upsert(
              { conversation_id: c.id, checked_at: nowIso, check_count: 1 },
              { onConflict: "conversation_id" },
            );
        } catch (e) {
          console.warn("[check-contract-paid] err", c.id, String(e).slice(0, 160));
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONC, list.length) }, () => worker()));

    return new Response(JSON.stringify({ ok: true, paid }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(
      JSON.stringify({ error: "internal", details: String(e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
