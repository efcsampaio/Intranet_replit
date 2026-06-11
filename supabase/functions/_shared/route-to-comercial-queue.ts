// Roteia uma conversa do cliente para a fila K2Talks "comercial".
// Substitui o handoff via WhatsApp para número externo (vendedor) por
// um handoff interno: o time comercial passa a ver a conversa direto
// no workspace K2Talks > Comercial e responde como atendente humano.
//
// Estratégia:
// - Se houver conversation_id (uuid em whatsapp_conversations), atualiza essa linha.
// - Caso contrário, tenta achar/criar uma whatsapp_conversations pelo telefone do cliente.
// - Sempre marca: queue_key='comercial', human_handoff=true, status='handoff'.

import { sanitizePhone } from "./whatsapp-cloud.ts";

export interface RouteResult {
  ok: boolean;
  conversation_id?: string;
  created?: boolean;
  error?: string;
}

export async function routeConversationToComercialQueue(opts: {
  admin: any;
  conversationId?: string | null;
  phone?: string | null;
  leadId?: string | null;
}): Promise<RouteResult> {
  const { admin, conversationId, phone, leadId } = opts;

  try {
    let convId = conversationId ?? null;

    if (!convId && phone) {
      const sanitized = sanitizePhone(phone);
      if (sanitized) {
        const { data: existing } = await admin
          .from("whatsapp_conversations")
          .select("id")
          .eq("phone", sanitized)
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(1)
          .maybeSingle();
        if (existing?.id) {
          convId = existing.id as string;
        } else {
          const { data: created, error: createErr } = await admin
            .from("whatsapp_conversations")
            .insert({
              phone: sanitized,
              status: "handoff",
              human_handoff: true,
              queue_key: "comercial",
              lead_id: leadId ?? null,
              last_message_at: new Date().toISOString(),
            })
            .select("id")
            .maybeSingle();
          if (createErr) {
            console.error("[route-comercial] insert error", createErr.message);
            return { ok: false, error: createErr.message };
          }
          return { ok: true, conversation_id: created?.id, created: true };
        }
      }
    }

    if (!convId) {
      return { ok: false, error: "conversation_id e phone ausentes" };
    }

    const { error: updErr } = await admin
      .from("whatsapp_conversations")
      .update({
        queue_key: "comercial",
        human_handoff: true,
        status: "handoff",
        last_message_at: new Date().toISOString(),
      })
      .eq("id", convId);

    if (updErr) {
      console.error("[route-comercial] update error", updErr.message);
      return { ok: false, error: updErr.message };
    }

    return { ok: true, conversation_id: convId, created: false };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[route-comercial] exception", msg);
    return { ok: false, error: msg };
  }
}
