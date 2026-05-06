// Drena a fila de disparos da campanha winback: envia 1 mensagem inicial por execução
// para clientes cuja janela `scheduled_send_at` já venceu. Chamado por pg_cron a cada 1min.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { resolveEvolutionInstance, evoBaseUrl } from "../_shared/evolution.ts";
import { isWithinBusinessHours } from "../_shared/business-hours.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEFAULT_TEMPLATE =
  `Oi {nome}! 👋 Aqui é a Elis, da K2 Network.\n\n` +
  `Vi que você esteve com a gente até {mes_cancelamento}{plano_clausula}. ` +
  `Estamos fazendo uma pesquisa rápida com quem deixou nossa base — me ajuda com ` +
  `2 perguntinhas? Prometo ser breve 🙏\n\n` +
  `Como está sendo sua experiência com o provedor atual?`;

function isJunkPlanName(v?: string | null) {
  if (!v) return true;
  const t = v.trim().toLowerCase();
  if (!t) return true;
  if (/^(cancel|baixa|estorno|multa|taxa|juros|desconto|acordo|renegoc|inadimpl|suspens|bloque|reativ|adesao|ades[aã]o|instala[cç][aã]o|migra[cç][aã]o|anterior)/i.test(t)) return true;
  return t.length < 4;
}
function looksLikeInternetPlan(v?: string | null) {
  return !!v && /(fibra|internet|plano|mega|giga|mbps|\b\d+\s*(m|mb|mega|g)\b)/i.test(v);
}
function safePlanName(v?: string | null) {
  if (!v) return null;
  const t = v.trim();
  if (isJunkPlanName(t) || !looksLikeInternetPlan(t)) return null;
  return t;
}
function sanitizePhone(raw: string) {
  const d = raw.replace(/\D/g, "");
  if (d.startsWith("55")) return d;
  if (d.length === 10 || d.length === 11) return `55${d}`;
  return d;
}
function firstName(full?: string) { return full ? full.trim().split(/\s+/)[0] : ""; }
function monthName(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
}
function renderTemplate(tpl: string, vars: Record<string, string>) {
  return tpl.replace(/\{(\w+)\}/g, (_m, k) => vars[k] ?? "");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const EVO_URL = Deno.env.get("EVOLUTION_API_URL");
    const EVO_KEY = Deno.env.get("EVOLUTION_API_KEY");
    const EVO_INSTANCE_HINT = Deno.env.get("EVOLUTION_INSTANCE");

    if (!EVO_URL || !EVO_KEY) {
      return new Response(JSON.stringify({ ok: false, error: "Evolution API not configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const resolved = await resolveEvolutionInstance({ url: EVO_URL, apiKey: EVO_KEY, hint: EVO_INSTANCE_HINT });
    const EVO_INSTANCE = resolved.instance;
    const evoUrl = `${evoBaseUrl(EVO_URL)}/message/sendText/${EVO_INSTANCE}`;

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const body = await req.json().catch(() => ({}));
    const limit: number = Math.min(Number((body as any)?.limit ?? 3), 100);
    const template: string = (body as any)?.message_template ?? DEFAULT_TEMPLATE;
    const force: boolean = Boolean((body as any)?.force);

    // Respeita horário comercial (segunda-sábado, 9h-20h SP) — exceto se force=true
    if (!force && !isWithinBusinessHours(new Date())) {
      return new Response(JSON.stringify({
        ok: true, processed: 0, skipped: "outside_business_hours",
      }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Itens elegíveis: nunca enviados, vencidos
    const { data: due, error: dueErr } = await admin
      .from("churn_campaigns")
      .select("id, ixc_contract_id, ixc_client_id, client_name, phone, city, old_plan_name, cancellation_date, cancellation_reason, cancellation_category, conversation_id, detected_pain_points, scheduled_send_at, status")
      .is("sent_at", null)
      .not("scheduled_send_at", "is", null)
      .lte("scheduled_send_at", new Date().toISOString())
      .in("status", ["pending", "scheduled"])
      .order("scheduled_send_at", { ascending: true })
      .limit(limit);

    if (dueErr) {
      return new Response(JSON.stringify({ ok: false, error: dueErr.message }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results: any[] = [];

    for (const row of (due ?? [])) {
      const phone = sanitizePhone(row.phone || "");
      if (!phone) {
        await admin.from("churn_campaigns").update({ status: "failed" }).eq("id", row.id);
        results.push({ id: row.id, ok: false, error: "phone vazio" });
        continue;
      }

      // 1) Conversa
      let conversationId = row.conversation_id as string | null;
      if (!conversationId) {
        const { data: existing } = await admin
          .from("whatsapp_conversations")
          .select("id")
          .eq("phone", phone)
          .order("last_message_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (existing?.id) conversationId = existing.id;
        else {
          const { data: nc } = await admin
            .from("whatsapp_conversations")
            .insert({ phone, status: "open" })
            .select("id")
            .single();
          conversationId = nc?.id ?? null;
        }
        if (conversationId) await admin.from("churn_campaigns").update({ conversation_id: conversationId }).eq("id", row.id);
      }

      // 2) Pain points (se ainda não houver)
      if (!row.detected_pain_points && row.ixc_client_id) {
        try {
          const ixcRes = await fetch(`${SUPABASE_URL}/functions/v1/ixc-query`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${SERVICE_ROLE}`, apikey: SERVICE_ROLE },
            body: JSON.stringify({ action: "get_tickets", client_id: row.ixc_client_id, limit: 100 }),
          });
          const ixcJson = await ixcRes.json().catch(() => ({}));
          if (ixcJson?.ok && Array.isArray(ixcJson.tickets)) {
            const techTickets = ixcJson.tickets.slice(0, 10).map((t: any) => ({
              id: t.id, data: t.data_abertura, status: t.status, assunto: t.assunto, setor: t.setor,
              titulo: t.titulo, mensagem: String(t.mensagem ?? "").slice(0, 300),
            }));
            await admin.from("churn_campaigns").update({
              detected_pain_points: {
                cancellation_reason_full: row.cancellation_reason ?? null,
                cancellation_category: row.cancellation_category ?? null,
                technical_tickets_12m: techTickets,
                technical_tickets_count: techTickets.length,
                generated_at: new Date().toISOString(),
              },
            }).eq("id", row.id);
          }
        } catch (e) { console.warn("ixc snapshot failed:", e); }
      }

      // 3) Mensagem
      const planoOk = safePlanName(row.old_plan_name);
      const message = renderTemplate(template, {
        nome: firstName(row.client_name),
        plano_antigo: planoOk ?? "que tinha com a gente",
        plano_clausula: planoOk ? ` no plano ${planoOk}` : "",
        mes_cancelamento: monthName(row.cancellation_date),
        cidade: row.city ?? "",
      });

      // 4) Envia
      let evoJson: any = {}, success = false, errorMsg: string | null = null;
      try {
        const evoRes = await fetch(evoUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: EVO_KEY },
          body: JSON.stringify({ number: phone, text: message }),
        });
        evoJson = await evoRes.json().catch(() => ({}));
        success = evoRes.ok;
        if (!success) errorMsg = `HTTP ${evoRes.status}: ${JSON.stringify(evoJson).slice(0, 200)}`;
      } catch (e) { errorMsg = e instanceof Error ? e.message : String(e); }

      if (success && conversationId) {
        await admin.from("whatsapp_messages").insert({
          conversation_id: conversationId, role: "assistant", content: message,
          metadata: { source: "churn_campaign", contract_id: row.ixc_contract_id, drained: true },
        });
        await admin.from("whatsapp_conversations")
          .update({ last_message_at: new Date().toISOString() })
          .eq("id", conversationId);
      }

      await admin.from("whatsapp_outreach").insert({
        phone, message, mode: "auto",
        status: success ? "success" : "failed",
        error: errorMsg, evolution_response: evoJson,
      });

      if (success) {
        const { data: cur } = await admin.from("churn_campaigns")
          .select("total_tentativas").eq("id", row.id).maybeSingle();
        const novasTentativas = ((cur as any)?.total_tentativas ?? 0) + 1;
        await admin.from("churn_campaigns").update({
          status: "sent",
          sent_at: new Date().toISOString(),
          status_winback: "acionado",
          total_tentativas: novasTentativas,
          ultimo_contato_em: new Date().toISOString(),
        }).eq("id", row.id);
      } else {
        await admin.from("churn_campaigns").update({ status: "failed" }).eq("id", row.id);
      }

      results.push({ id: row.id, ok: success, error: errorMsg });
    }

    // Conta pendências para retorno
    const { count: pending } = await admin
      .from("churn_campaigns")
      .select("id", { count: "exact", head: true })
      .is("sent_at", null)
      .not("scheduled_send_at", "is", null);

    return new Response(JSON.stringify({
      ok: true, processed: results.length, pending: pending ?? 0, results,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("churn-campaign-drain error:", msg);
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
