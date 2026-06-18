// k2cob-check-pix-paid: consulta o IXC para verificar se o título PIX
// vinculado à conversa foi pago. Atualiza payment_confirmed_at quando
// detecta status "R" (recebido) ou data_pagamento preenchida.
//
// Body: { conversation_id: string }
// Resposta: { ok, paid, paid_at, titulo_id, status }
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";

async function ixcPost(
  apiToken: string,
  endpoint: string,
  payload: Record<string, string>,
  listar = false,
) {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(apiToken)}`,
  };
  if (listar) headers["ixcsoft"] = "listar";
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) params.append(k, v);
  const res = await fetch(`${IXC_BASE_URL}/${endpoint}`, {
    method: "POST",
    headers,
    body: params.toString(),
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`IXC ${endpoint}: non-json`);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS")
    return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || Deno.env.get("IXC_API_TOKEN") || "";

    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user },
    } = await userClient.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "unauthenticated" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const conversation_id = String(body?.conversation_id ?? "").trim();
    if (!conversation_id) {
      return new Response(JSON.stringify({ error: "missing_conversation_id" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    // Permissão: admin ou cobranca
    const { data: roles } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id);
    const allowed = (roles ?? []).some((r: any) =>
      ["admin", "cobranca", "supervisor"].includes(String(r.role)),
    );
    if (!allowed) {
      return new Response(JSON.stringify({ error: "forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: conv } = await admin
      .from("k2cob_conversations")
      .select(
        "id, status, pix_titulo_id, ixc_contract_id, payment_confirmed_at, phone, assigned_to",
      )
      .eq("id", conversation_id)
      .single();


    if (!conv) {
      return new Response(JSON.stringify({ error: "not_found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if ((conv as any).payment_confirmed_at) {
      return new Response(
        JSON.stringify({
          ok: true,
          paid: true,
          paid_at: (conv as any).payment_confirmed_at,
          cached: true,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    let tituloId = (conv as any).pix_titulo_id as string | null;

    // Fallback: pega da carteira-alvo se a conversa não tem ainda
    if (!tituloId && (conv as any).ixc_contract_id) {
      const { data: alvo } = await admin
        .from("k2cob_contratos_alvo")
        .select("pix_titulo_id")
        .eq("ixc_contract_id", (conv as any).ixc_contract_id)
        .maybeSingle();
      tituloId = (alvo as any)?.pix_titulo_id ?? null;
    }

    if (!IXC_TOKEN) {
      return new Response(
        JSON.stringify({ ok: false, error: "missing_ixc_token" }),
        {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    let paid = false;
    let paidAt: string | null = null;
    let statusIxc: string | null = null;

    if (tituloId) {
      // Consulta direta pelo id do título
      try {
        const grid = JSON.stringify([
          { TB: "fn_areceber.id", OP: "=", P: tituloId },
        ]);
        const res = await ixcPost(
          IXC_TOKEN,
          "fn_areceber",
          {
            qtype: "fn_areceber.id",
            query: tituloId,
            oper: "=",
            page: "1",
            rp: "1",
            sortname: "fn_areceber.id",
            sortorder: "asc",
            grid_param: grid,
          },
          true,
        );
        const t = Array.isArray(res?.registros) ? res.registros[0] : null;
        if (t) {
          statusIxc = String(t.status ?? "");
          const dp = t.data_pagamento || t.dt_pagamento || null;
          if (statusIxc === "R" || (dp && String(dp).length >= 10)) {
            paid = true;
            paidAt = dp ? `${String(dp).slice(0, 10)}T00:00:00-03:00` : null;
          }
        }
      } catch (e) {
        console.warn("ixc check failed", String(e));
      }
    }

    const nowIso = new Date().toISOString();
    // payment_confirmed_at é mudança real → conversations (dispara realtime)
    let autoClosed = false;
    if (paid) {
      const updates: Record<string, unknown> = {
        payment_confirmed_at: paidAt ?? nowIso,
      };
      // Auto-encerramento: cliente pagou e não há agente humano vinculado
      // (se houvesse dúvida/questão, o bot teria escalado e assigned_to estaria preenchido).
      const canAutoClose =
        !(conv as any).assigned_to &&
        (conv as any).status !== "encerrada";
      if (canAutoClose) {
        updates.status = "encerrada";
        updates.outcome = "sucesso";
        updates.closed_at = nowIso;
        updates.closing_note = "Encerramento automático — pagamento confirmado";
        autoClosed = true;
      }
      await admin
        .from("k2cob_conversations")
        .update(updates)
        .eq("id", conversation_id);
      if (autoClosed) {
        await admin.from("k2cob_conversation_events").insert({
          conversation_id,
          event_type: "encerrado",
          note: "auto: pagamento confirmado [sucesso]",
        });
      }
    }

    // Telemetria da checagem → tabela separada (fora do realtime)
    await admin
      .from("k2cob_payment_checks")
      .upsert(
        { conversation_id, checked_at: nowIso, check_count: 1 },
        { onConflict: "conversation_id" },
      );

    // Cópia aos masters: 1ª confirmação de PIX pago
    if (paid) {
      try {
        const { data: alvoInfo } = await admin
          .from("k2cob_contratos_alvo")
          .select("client_name, valor_em_aberto")
          .eq("ixc_contract_id", String((conv as any).ixc_contract_id ?? ""))
          .maybeSingle();
        const valor = Number((alvoInfo as any)?.valor_em_aberto ?? 0);
        const valorFmt = valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
        fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-master`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
          },
          body: JSON.stringify({
            kind: "k2cob_pix_paid",
            message:
              `✅ *K2Cob — PIX pago*\n\n` +
              `Cliente: ${(alvoInfo as any)?.client_name || (conv as any).phone}\n` +
              `Contrato: ${(conv as any).ixc_contract_id}\n` +
              `Valor: ${valorFmt}\n` +
              `Pago em: ${(paidAt ?? nowIso).slice(0, 19).replace("T", " ")}`,
            phone: (conv as any).phone,
            client_name: (alvoInfo as any)?.client_name ?? null,
            conversation_id,
          }),
        }).catch((e) => console.warn("notify-master k2cob_pix_paid failed:", e));
      } catch (e) {
        console.warn("[check-pix-paid] notify-master block error:", e);
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        paid,
        paid_at: paid ? (paidAt ?? nowIso) : null,
        titulo_id: tituloId,
        status: statusIxc,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(
      JSON.stringify({ error: "internal", details: String(e) }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
