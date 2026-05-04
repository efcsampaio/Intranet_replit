// Dispara a 1ª mensagem da Cecília para clientes cancelados (win-back).
// Recebe array de cancelados (vindo do ixc-query/list_churn) + IDs do admin selecionou.
// Cria registros em churn_campaigns, cria conversa whatsapp_conversations vinculada,
// e envia a 1ª mensagem via Evolution API.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { resolveEvolutionInstance, evoBaseUrl } from "../_shared/evolution.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

interface ChurnItem {
  contract_id: string;
  client_id: string;
  client_name: string;
  phone: string;
  city?: string;
  old_plan?: string | null;
  old_value?: number | null;
  activation_date?: string | null;
  cancellation_date: string;
  tenure_days?: number | null;
  cancellation_reason?: string | null;
  cancellation_category?: string | null;
  pain_points_override?: any;
}

interface Body {
  items: ChurnItem[];
  message_template?: string; // override opcional
  campaign_label?: string;
  interval_seconds?: number; // intervalo entre cada cliente; default 120s
}

const DEFAULT_TEMPLATE =
  `Oi {nome}! 👋 Aqui é a Elis, da K2 Network.\n\n` +
  `Vi que você esteve com a gente até {mes_cancelamento}{plano_clausula}. ` +
  `Estamos fazendo uma pesquisa rápida com quem deixou nossa base — me ajuda com ` +
  `2 perguntinhas? Prometo ser breve 🙏\n\n` +
  `Como está sendo sua experiência com o provedor atual?`;

// Detecta nomes de plano "lixo" (status financeiro, não um plano real)
function isJunkPlanName(value: string | null | undefined): boolean {
  if (!value) return true;
  const t = value.trim().toLowerCase();
  if (!t) return true;
  if (/^(cancel|baixa|estorno|multa|taxa|juros|desconto|acordo|renegoc|inadimpl|suspens|bloque|reativ|adesao|ades[aã]o|instala[cç][aã]o|migra[cç][aã]o|anterior)/i.test(t)) return true;
  if (t.length < 4) return true;
  return false;
}

function looksLikeInternetPlan(value: string | null | undefined): boolean {
  if (!value) return false;
  return /(fibra|internet|plano|mega|giga|mbps|\b\d+\s*(m|mb|mega|g)\b)/i.test(value);
}

function safePlanName(value: string | null | undefined): string | null {
  if (!value) return null;
  const t = value.trim();
  if (isJunkPlanName(t)) return null;
  if (!looksLikeInternetPlan(t)) return null;
  return t;
}

function sanitizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("55")) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

function firstName(full?: string): string {
  if (!full) return "";
  return full.trim().split(/\s+/)[0];
}

function monthName(dateIso?: string | null): string {
  if (!dateIso) return "";
  const d = new Date(dateIso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
}

function normalizeIxcMonthlyValue(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number"
    ? value
    : Number(String(value).replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Number((n >= 1000 ? n / 100 : n).toFixed(2));
}

function renderTemplate(tpl: string, vars: Record<string, string>): string {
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
      return new Response(
        JSON.stringify({ error: "Evolution API not configured" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Resolve instância (com fallback automático se o secret estiver inválido)
    let EVO_INSTANCE: string;
    try {
      const resolved = await resolveEvolutionInstance({
        url: EVO_URL, apiKey: EVO_KEY, hint: EVO_INSTANCE_HINT,
      });
      EVO_INSTANCE = resolved.instance;
      console.log(`[churn-launch] using instance="${EVO_INSTANCE}" source=${resolved.source}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return new Response(JSON.stringify({ error: `Evolution: ${msg}` }), {
        status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Auth: pega user logado para selected_by
    const authHeader = req.headers.get("Authorization") ?? "";
    const adminClient = createClient(SUPABASE_URL, SERVICE_ROLE);

    let selectedBy: string | null = null;
    if (authHeader) {
      const userClient = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_ANON_KEY")!, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: { user } } = await userClient.auth.getUser();
      selectedBy = user?.id ?? null;
    }

    const body = (await req.json()) as Body;
    if (!Array.isArray(body.items) || body.items.length === 0) {
      return new Response(JSON.stringify({ error: "items vazio" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (body.items.length > 100) {
      return new Response(JSON.stringify({ error: "Máximo 100 por lote" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const template = body.message_template ?? DEFAULT_TEMPLATE;

    const evoUrl = `${evoBaseUrl(EVO_URL)}/message/sendText/${EVO_INSTANCE}`;

    const results: any[] = [];

    for (const item of body.items) {
      const phone = sanitizePhone(item.phone);
      if (!phone) {
        results.push({ contract_id: item.contract_id, ok: false, error: "phone vazio" });
        continue;
      }

      // 1) Cria/obtém conversa
      let conversationId: string | null = null;
      const { data: existingConv } = await adminClient
        .from("whatsapp_conversations")
        .select("id")
        .eq("phone", phone)
        .order("last_message_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (existingConv?.id) {
        conversationId = existingConv.id;
      } else {
        const { data: newConv, error: convErr } = await adminClient
          .from("whatsapp_conversations")
          .insert({ phone, status: "open" })
          .select("id")
          .single();
        if (convErr) {
          results.push({ contract_id: item.contract_id, ok: false, error: `conv: ${convErr.message}` });
          continue;
        }
        conversationId = newConv.id;
      }

      // 1.5) Snapshot de chamados técnicos (últimos 12 meses) via ixc-query
      // Se vier pain_points_override no item, usa direto e pula IXC
      let painPoints: any = item.pain_points_override ?? null;
      if (!painPoints) try {
        const ixcRes = await fetch(`${SUPABASE_URL}/functions/v1/ixc-query`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${SERVICE_ROLE}`,
            apikey: SERVICE_ROLE,
          },
          body: JSON.stringify({ action: "get_tickets", client_id: item.client_id, limit: 100 }),
        });
        const ixcJson = await ixcRes.json().catch(() => ({}));
        if (ixcJson?.ok && Array.isArray(ixcJson.tickets)) {
          const techTickets = ixcJson.tickets.slice(0, 10).map((t: any) => ({
            id: t.id,
            data: t.data_abertura,
            status: t.status,
            assunto: t.assunto,
            setor: t.setor,
            titulo: t.titulo,
            mensagem: String(t.mensagem ?? "").slice(0, 300),
          }));
          painPoints = {
            cancellation_reason_full: item.cancellation_reason ?? null,
            cancellation_category: item.cancellation_category ?? null,
            technical_tickets_12m: techTickets,
            technical_tickets_count: techTickets.length,
            generated_at: new Date().toISOString(),
          };
        }
      } catch (e) {
        console.warn("ixc tickets snapshot failed:", e);
      }

      // 2) Insere campanha (upsert no contract_id)
      const { error: campErr } = await adminClient
        .from("churn_campaigns")
        .upsert({
          ixc_contract_id: item.contract_id,
          ixc_client_id: item.client_id,
          client_name: item.client_name,
          phone,
          city: item.city ?? null,
          old_plan_name: item.old_plan ?? null,
          old_plan_value: normalizeIxcMonthlyValue(item.old_value),
          activation_date: item.activation_date ?? null,
          cancellation_date: item.cancellation_date,
          tenure_days: item.tenure_days ?? null,
          cancellation_reason: item.cancellation_reason ?? null,
          cancellation_category: item.cancellation_category ?? null,
          detected_pain_points: painPoints,
          status: "pending",
          conversation_id: conversationId,
          selected_by: selectedBy,
        }, { onConflict: "ixc_contract_id" });

      if (campErr) {
        results.push({ contract_id: item.contract_id, ok: false, error: `camp: ${campErr.message}` });
        continue;
      }


      // 3) Renderiza mensagem
      const planoOk = safePlanName(item.old_plan);
      const message = renderTemplate(template, {
        nome: firstName(item.client_name),
        plano_antigo: planoOk ?? "que tinha com a gente",
        plano_clausula: planoOk ? ` no plano ${planoOk}` : "",
        mes_cancelamento: monthName(item.cancellation_date),
        cidade: item.city ?? "",
      });

      // 4) Envia via Evolution
      let evoJson: any = {};
      let success = false;
      let errorMsg: string | null = null;
      try {
        console.log(`[churn-launch] POST ${evoUrl}`);
        const evoRes = await fetch(evoUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: EVO_KEY },
          body: JSON.stringify({ number: phone, text: message }),
        });
        evoJson = await evoRes.json().catch(() => ({}));
        success = evoRes.ok;
        if (!success) errorMsg = `HTTP ${evoRes.status}: ${JSON.stringify(evoJson).slice(0, 200)}`;
      } catch (e) {
        errorMsg = e instanceof Error ? e.message : String(e);
      }

      // 5) Registra na tabela whatsapp_messages (lado assistant) + outreach
      if (success && conversationId) {
        await adminClient.from("whatsapp_messages").insert({
          conversation_id: conversationId,
          role: "assistant",
          content: message,
          metadata: { source: "churn_campaign", contract_id: item.contract_id },
        });
        await adminClient
          .from("whatsapp_conversations")
          .update({ last_message_at: new Date().toISOString() })
          .eq("id", conversationId);
      }

      await adminClient.from("whatsapp_outreach").insert({
        phone,
        message,
        mode: "auto",
        status: success ? "success" : "failed",
        error: errorMsg,
        evolution_response: evoJson,
      });

      // 6) Atualiza status da campanha + funil de winback (acompanhamento de acionamentos)
      if (success) {
        // Lê tentativas atuais para incrementar (não usamos sql raw aqui).
        const { data: cur } = await adminClient
          .from("churn_campaigns")
          .select("total_tentativas")
          .eq("ixc_contract_id", item.contract_id)
          .maybeSingle();
        const novasTentativas = ((cur as any)?.total_tentativas ?? 0) + 1;

        await adminClient
          .from("churn_campaigns")
          .update({
            status: "sent",
            sent_at: new Date().toISOString(),
            status_winback: "acionado",
            total_tentativas: novasTentativas,
            ultimo_contato_em: new Date().toISOString(),
          })
          .eq("ixc_contract_id", item.contract_id);
      } else {
        await adminClient
          .from("churn_campaigns")
          .update({ status: "failed" })
          .eq("ixc_contract_id", item.contract_id);
      }

      results.push({
        contract_id: item.contract_id,
        ok: success,
        error: errorMsg,
        conversation_id: conversationId,
      });
    }

    const okCount = results.filter((r) => r.ok).length;
    return new Response(
      JSON.stringify({
        ok: true,
        total: results.length,
        success: okCount,
        failed: results.length - okCount,
        results,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("churn-campaign-launch error:", msg);
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
