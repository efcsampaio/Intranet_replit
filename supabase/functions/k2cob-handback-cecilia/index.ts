// Devolve uma conversa K2Cob para a Cecília (bot do CRM).
// - Encerra a conversa em k2cob_conversations.
// - Reativa o bot em whatsapp_conversations (human_handoff=false).
// - Atualiza retencao_final_alvo.status para 'em_negociacao'.
// - Registra evento 'devolvido_cecilia' no histórico.
//
// Body: { conversation_id: string, note?: string }

import { createClient } from "npm:@supabase/supabase-js@2.45.0";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
import { z } from "https://esm.sh/zod@3.23.8";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

const BodySchema = z.object({
  conversation_id: z.string().uuid(),
  note: z.string().max(2000).optional(),
});

const ALLOWED_ROLES = new Set(["cobranca", "supervisor", "admin"]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "missing auth" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !user) {
      return new Response(JSON.stringify({ error: "invalid token" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const { data: roles } = await admin
      .from("user_roles").select("role").eq("user_id", user.id);
    const roleSet = new Set((roles ?? []).map((r: any) => r.role));
    const { data: prof } = await admin
      .from("profiles").select("role, name").eq("user_id", user.id).maybeSingle();
    if (prof?.role) roleSet.add(prof.role);
    if (!Array.from(roleSet).some((r) => ALLOWED_ROLES.has(r as string))) {
      return new Response(JSON.stringify({ error: "forbidden" }), {
        status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const parsed = BodySchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return new Response(JSON.stringify({ error: parsed.error.flatten().fieldErrors }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const { conversation_id, note } = parsed.data;

    const { data: conv, error: convErr } = await admin
      .from("k2cob_conversations")
      .select("id, phone, assigned_to, status, origem")
      .eq("id", conversation_id)
      .maybeSingle();
    if (convErr || !conv) {
      return new Response(JSON.stringify({ error: "conversa não encontrada" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const nowIso = new Date().toISOString();

    // 1. Encerra conversa K2Cob
    await admin
      .from("k2cob_conversations")
      .update({
        status: "encerrada",
        closed_at: nowIso,
        closed_by: user.id,
        closing_note: note ?? "Devolvido para Cecília",
        outcome: "devolvido_cecilia",
      })
      .eq("id", conversation_id);

    // 2. Evento histórico
    await admin.from("k2cob_conversation_events").insert({
      conversation_id,
      event_type: "devolvido_cecilia",
      from_user_id: conv.assigned_to,
      to_user_id: null,
      note: note ?? null,
      created_by: user.id,
    });

    // 3. Reativa Cecília na conversa whatsapp (mesmo telefone)
    if (conv.phone) {
      await admin
        .from("whatsapp_conversations")
        .update({
          human_handoff: false,
          status: "open",
          assigned_to: null,
          assigned_at: null,
        })
        .eq("phone", conv.phone);

      // Volta o alvo da Retenção Final para acompanhar a Cecília (match por telefone)
      const digits = conv.phone.replace(/\D+/g, "");
      const variants = Array.from(new Set([
        digits,
        digits.startsWith("55") ? digits.slice(2) : `55${digits}`,
      ])).filter(Boolean);
      await admin
        .from("retencao_final_alvo")
        .update({
          status: "responded",
          assigned_to: null,
          handoff_briefing: `Devolvido à Cecília por ${prof?.name ?? "supervisor"} em ${nowIso}${
            note ? ` — ${note}` : ""
          }`,
        })
        .in("phone", variants)
        .eq("status", "encaminhado");
    }


    return new Response(JSON.stringify({ ok: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    console.error("[k2cob-handback-cecilia] error", e?.message ?? String(e));
    return new Response(JSON.stringify({ error: e?.message ?? "internal error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
