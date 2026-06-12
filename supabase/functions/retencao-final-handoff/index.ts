// Atribui (assume ou transfere) uma conversa de Retenção Final a um atendente.
// - Pausa o bot Cecília (human_handoff=true).
// - Define assigned_to/assigned_at na conversa e no alvo.
// - Atualiza status do alvo para 'encaminhado' + handoff_sent_at.
// - Notifica o atendente via push.
//
// Body: { retencao_id: string, assignee_user_id: string }
//   assignee_user_id pode ser o próprio caller (assumir) ou outro usuário (transferir).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "https://esm.sh/zod@3.23.8";
import { notifyUsersPush } from "../_shared/notify-user-push.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

const BodySchema = z.object({
  retencao_id: z.string().uuid(),
  assignee_user_id: z.string().uuid(),
});

const ALLOWED_ASSIGNEE_ROLES = new Set(["cobranca", "supervisor", "admin"]);
const ALLOWED_CALLER_ROLES = new Set(["supervisor", "admin"]);

function normalizePhone(p?: string | null) {
  if (!p) return null;
  const d = p.replace(/\D+/g, "");
  if (d.length < 10) return null;
  return d.startsWith("55") ? d : `55${d}`;
}

function isSelfAssign(callerId: string, assigneeId: string) {
  return callerId === assigneeId;
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "missing auth" }), {
        status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Valida o usuário chamador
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

    // Verifica papel do chamador (precisa ser supervisor ou admin)
    const { data: callerRoles } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id);
    const callerRoleSet = new Set((callerRoles ?? []).map((r: any) => r.role));
    const { data: callerProfile } = await admin
      .from("profiles")
      .select("role, name")
      .eq("user_id", user.id)
      .maybeSingle();
    if (callerProfile?.role) callerRoleSet.add(callerProfile.role);

    const callerCan = Array.from(callerRoleSet).some((r) => ALLOWED_CALLER_ROLES.has(r as string));
    if (!callerCan) {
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
    const { retencao_id, assignee_user_id } = parsed.data;

    // Verifica papel do assignee
    const { data: assigneeRoles } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", assignee_user_id);
    const assigneeRoleSet = new Set((assigneeRoles ?? []).map((r: any) => r.role));
    const { data: assigneeProfile } = await admin
      .from("profiles")
      .select("role, name")
      .eq("user_id", assignee_user_id)
      .maybeSingle();
    if (assigneeProfile?.role) assigneeRoleSet.add(assigneeProfile.role);

    const assigneeOk = Array.from(assigneeRoleSet).some(
      (r) => ALLOWED_ASSIGNEE_ROLES.has(r as string),
    );
    if (!assigneeOk) {
      return new Response(JSON.stringify({ error: "assignee must be cobranca or supervisor" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Busca o alvo e a conversa
    const { data: alvo, error: alvoErr } = await admin
      .from("retencao_final_alvo")
      .select("id, client_name, phone, conversation_id, motivo_categoria, ixc_client_id, ixc_contract_id")
      .eq("id", retencao_id)
      .maybeSingle();
    if (alvoErr || !alvo) {
      return new Response(JSON.stringify({ error: "retencao not found" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const phoneNorm = normalizePhone(alvo.phone);
    const nowIso = new Date().toISOString();

    // Resolve conversation_id (whatsapp/Cecília) se necessário (pelo telefone)
    let conversationId: string | null = alvo.conversation_id ?? null;
    if (!conversationId && phoneNorm) {
      const { data: conv } = await admin
        .from("whatsapp_conversations")
        .select("id")
        .eq("phone", phoneNorm)
        .order("last_message_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (conv?.id) conversationId = conv.id;
    }

    // Pausa o bot Cecília + atribui na conversa do CRM
    if (conversationId) {
      await admin
        .from("whatsapp_conversations")
        .update({
          human_handoff: true,
          status: "handoff",
          assigned_to: assignee_user_id,
          assigned_at: nowIso,
        })
        .eq("id", conversationId);
    }

    // === Espelha no K2Cob para aparecer em "Meus atendimentos" do supervisor ===
    let k2cobConvId: string | null = null;
    if (phoneNorm) {
      // Busca conversa aberta no K2Cob por telefone (índice parcial garante única não-encerrada)
      const { data: existingK2 } = await admin
        .from("k2cob_conversations")
        .select("id")
        .eq("phone", phoneNorm)
        .neq("status", "encerrada")
        .maybeSingle();

      if (existingK2?.id) {
        k2cobConvId = existingK2.id;
        await admin
          .from("k2cob_conversations")
          .update({
            status: "em_atendimento",
            assigned_to: assignee_user_id,
            assigned_at: nowIso,
            client_name: alvo.client_name,
            ixc_client_id: alvo.ixc_client_id ?? null,
            ixc_contract_id: alvo.ixc_contract_id ?? null,
            last_message_at: nowIso,
          })
          .eq("id", k2cobConvId);
      } else {
        const { data: created, error: createErr } = await admin
          .from("k2cob_conversations")
          .insert({
            phone: phoneNorm,
            client_name: alvo.client_name,
            ixc_client_id: alvo.ixc_client_id ?? null,
            ixc_contract_id: alvo.ixc_contract_id ?? null,
            status: "em_atendimento",
            assigned_to: assignee_user_id,
            assigned_at: nowIso,
            last_message_at: nowIso,
            origem: "retencao_final",
          })
          .select("id")
          .single();
        if (createErr) {
          console.error("[retencao-final-handoff] k2cob insert failed", createErr.message);
        } else {
          k2cobConvId = created?.id ?? null;
        }
      }

      // Copia histórico do Cecília (whatsapp_messages) para k2cob_messages, idempotente
      if (k2cobConvId && conversationId) {
        const { data: srcMsgs } = await admin
          .from("whatsapp_messages")
          .select("role, content, wa_message_id, created_at, metadata")
          .eq("conversation_id", conversationId)
          .order("created_at", { ascending: true });

        if (srcMsgs && srcMsgs.length) {
          const { data: alreadyImported } = await admin
            .from("k2cob_messages")
            .select("wa_message_id")
            .eq("conversation_id", k2cobConvId)
            .eq("imported_from", "crm_cecilia");
          const have = new Set(
            (alreadyImported ?? []).map((m: any) => m.wa_message_id).filter(Boolean),
          );

          const toInsert = srcMsgs
            .filter((m: any) => !m.wa_message_id || !have.has(m.wa_message_id))
            .map((m: any) => {
              const direction = m.role === "user" ? "inbound" : "outbound";
              const mediaUrl = m.metadata?.media_url ?? null;
              const mediaType = m.metadata?.media_type ?? null;
              return {
                conversation_id: k2cobConvId,
                direction,
                body: m.content ?? "",
                media_url: mediaUrl,
                media_type: mediaType,
                wa_message_id: m.wa_message_id ?? null,
                wa_status: null,
                created_at: m.created_at,
                imported_from: "crm_cecilia",
                imported_at: nowIso,
                original_created_at: m.created_at,
              };
            });

          if (toInsert.length) {
            const { error: insErr } = await admin.from("k2cob_messages").insert(toInsert);
            if (insErr) console.error("[retencao-final-handoff] history copy failed", insErr.message);
          }
        }
      }

      // Registra evento(s) no histórico do K2Cob
      if (k2cobConvId) {
        // Origem da conversa (uma vez por conversation)
        const { data: hasOrigin } = await admin
          .from("k2cob_conversation_events")
          .select("id")
          .eq("conversation_id", k2cobConvId)
          .eq("event_type", "origem_retencao_final")
          .limit(1)
          .maybeSingle();
        if (!hasOrigin) {
          await admin.from("k2cob_conversation_events").insert({
            conversation_id: k2cobConvId,
            event_type: "origem_retencao_final",
            note: `Cliente vindo de Retenção Final (${alvo.motivo_categoria ?? "—"}).`,
            created_by: user.id,
          });
        }
        // Atendido/transferido
        await admin.from("k2cob_conversation_events").insert({
          conversation_id: k2cobConvId,
          event_type: isSelfAssign(user.id, assignee_user_id) ? "atendido" : "transferido_agente",
          from_user_id: isSelfAssign(user.id, assignee_user_id) ? null : user.id,
          to_user_id: assignee_user_id,
          note: null,
          created_by: user.id,
        });
      }
    }


    // Atualiza alvo (status -> encaminhado + assignee)
    await admin
      .from("retencao_final_alvo")
      .update({
        status: "encaminhado",
        assigned_to: assignee_user_id,
        handoff_sent_at: nowIso,
        conversation_id: conversationId,
        handoff_briefing: `Atribuído por ${callerProfile?.name ?? "supervisor"} em ${nowIso}`,
      })
      .eq("id", retencao_id);

    // Notifica o atendente via push
    const isSelf = assignee_user_id === user.id;

    await notifyUsersPush({
      userIds: [assignee_user_id],
      title: isSelf ? "Conversa assumida" : "Nova conversa atribuída",
      body: isSelf
        ? `Você assumiu ${alvo.client_name}. Disponível em "Meus atendimentos" no K2Cob.`
        : `${callerProfile?.name ?? "Supervisor"} atribuiu ${alvo.client_name} a você no K2Cob.`,
      level: "alto",
      url: "/k2cob?view=agente",
      tag: `retencao-handoff-${retencao_id}`,
    });

    return new Response(
      JSON.stringify({
        ok: true,
        conversation_id: conversationId,
        k2cob_conversation_id: k2cobConvId,
        assigned_to: assignee_user_id,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );

  } catch (e: any) {
    console.error("[retencao-final-handoff] error", e?.message ?? String(e));
    return new Response(JSON.stringify({ error: e?.message ?? "internal error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
