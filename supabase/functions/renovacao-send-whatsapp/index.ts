// renovacao-send-whatsapp: envia mensagem individual de renovação via Meta Cloud
// (mesmas credenciais do CRM, persona Cecilia). Respeita crm_blacklist.
// Persiste o resultado em `renovacao_outreach` para KPIs e enriquecimento.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText, sanitizePhone } from "../_shared/whatsapp-cloud.ts";
import { checkOutboundAndLog as checkOutbound, logOutbound } from "../_shared/outbound-guard.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "unauthenticated" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", user.id);
    const allowed = (roles ?? []).some((r: any) => ["admin", "cobranca", "comercial", "supervisor"].includes(String(r.role)));
    if (!allowed) {
      return new Response(JSON.stringify({ error: "forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const renovacaoId = String(body?.renovacao_id ?? "").trim();
    const text = String(body?.text ?? "").trim();
    if (!renovacaoId || !text) {
      return new Response(JSON.stringify({ error: "missing_params" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (text.length > 4000) {
      return new Response(JSON.stringify({ error: "text_too_long" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: row, error: rowErr } = await admin
      .from("contratos_renovacao")
      .select("id, ixc_cliente_id, ixc_contrato_id, cliente_telefone, cliente_nome")
      .eq("id", renovacaoId)
      .maybeSingle();
    if (rowErr || !row) {
      return new Response(JSON.stringify({ error: "renovacao_not_found" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!row.cliente_telefone) {
      await admin.from("renovacao_outreach").insert({
        renovacao_id: renovacaoId,
        ixc_contrato_id: row.ixc_contrato_id,
        ixc_cliente_id: row.ixc_cliente_id,
        phone: null,
        persona: "Cecilia",
        status: "failed",
        failure_category: "phone_missing",
        failure_reason: "Cliente sem telefone cadastrado",
        triggered_by: user.id,
      });
      return new Response(JSON.stringify({ error: "no_phone" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Blacklist + opt-out + throttle (Meta spam compliance)
    const guard = await checkOutbound(admin, {
      phone: row.cliente_telefone,
      clientId: row.ixc_cliente_id,
      contractId: row.ixc_contrato_id,
      queueKey: "renovacao",
    });
    if (!guard.allowed) {
      const cat = guard.reason === "optout" ? "optout" : "blocked";
      await admin.from("renovacao_outreach").insert({
        renovacao_id: renovacaoId,
        ixc_contrato_id: row.ixc_contrato_id,
        ixc_cliente_id: row.ixc_cliente_id,
        phone: row.cliente_telefone,
        persona: "Cecilia",
        status: "failed",
        failure_category: cat,
        failure_reason: `${guard.reason}: ${guard.message ?? ""}`.slice(0, 500),
        triggered_by: user.id,
      });
      return new Response(
        JSON.stringify({ error: `blocked_${guard.reason}`, message: guard.message }),
        { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "whatsapp_credentials_missing" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const phone = sanitizePhone(row.cliente_telefone);
    const result = await sendText(creds, phone, text);

    // Log estruturado (auditoria simples, sem tabela dedicada nesta v1)
    console.log("[renovacao-send-whatsapp]", JSON.stringify({
      renovacao_id: row.id,
      ixc_cliente_id: row.ixc_cliente_id,
      ixc_contrato_id: row.ixc_contrato_id,
      phone,
      ok: result.ok,
      message_id: result.messageId ?? null,
      error: result.error ?? null,
      by: user.id,
    }));

    // Persiste outreach (sucesso ou falha) para KPIs e enriquecimento futuro
    await admin.from("renovacao_outreach").insert({
      renovacao_id: row.id,
      ixc_contrato_id: row.ixc_contrato_id,
      ixc_cliente_id: row.ixc_cliente_id,
      phone,
      persona: "Cecilia",
      template_name: "renovacao_presente_mega_v1",
      status: result.ok ? "sent" : "failed",
      failure_category: result.ok ? null : "meta_error",
      failure_reason: result.ok ? null : (result.error ?? "send_failed").slice(0, 500),
      meta_message_id: result.messageId ?? null,
      triggered_by: user.id,
    });

    if (result.ok) {
      await logOutbound(admin, {
        phone,
        queueKey: "renovacao",
        functionName: "renovacao-send-whatsapp",
      });
      await admin
        .from("contratos_renovacao")
        .update({
          status_negociacao: "em_negociacao",
          ultimo_contato_at: new Date().toISOString(),
          responsavel_user_id: user.id,
        })
        .eq("id", renovacaoId);

      // Garante uma whatsapp_conversations para que a conversa apareça na
      // fila "renovacao" do K2Talks (aba Atendimento) mesmo antes de o
      // cliente responder. Idempotente por telefone.
      try {
        const { data: existing } = await admin
          .from("whatsapp_conversations")
          .select("id, queue_key")
          .eq("phone", phone)
          .order("last_message_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        const nowIso = new Date().toISOString();
        if (existing?.id) {
          await admin
            .from("whatsapp_conversations")
            .update({
              queue_key: "renovacao",
              status: "open",
              last_message_at: nowIso,
              updated_at: nowIso,
            })
            .eq("id", existing.id);
        } else {
          await admin.from("whatsapp_conversations").insert({
            phone,
            queue_key: "renovacao",
            status: "open",
            last_message_at: nowIso,
          });
        }
      } catch (e) {
        console.warn("[renovacao-send-whatsapp] whatsapp_conversations upsert failed:", e);
      }
    }

    return new Response(JSON.stringify({
      ok: result.ok,
      message_id: result.messageId ?? null,
      error: result.error ?? null,
    }), {
      status: result.ok ? 200 : 502,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[renovacao-send-whatsapp] error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
