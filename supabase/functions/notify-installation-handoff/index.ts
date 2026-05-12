// Dispara handoff humano quando cliente em fluxo de instalação manda mensagem
// que está fora do escopo do bot (ex: pedido de mudança de horário após confirmar).
// Envia template `handoff_humano_atendimento` para os números dos responsáveis.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import {
  getCloudCredentials,
  sendTemplate,
  sanitizePhone,
} from "../_shared/whatsapp-cloud.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY") || "";

// Números fixos dos responsáveis pelo handoff humano de instalações
const HANDOFF_NUMBERS = ["5511961786502", "5511961813037", "5511978625686"];
const TEMPLATE_NAME = "handoff_humano_atendimento";
const TEMPLATE_LANG = "pt_BR";

async function summarizeWithAI(opts: {
  customerName: string;
  scheduled: string;
  recentMessages: Array<{ role: string; content: string }>;
}): Promise<string> {
  if (!LOVABLE_API_KEY) {
    const last = opts.recentMessages.filter((m) => m.role === "user").slice(-1)[0];
    return last?.content?.slice(0, 180) || "Cliente solicitou atendimento humano.";
  }
  try {
    const transcript = opts.recentMessages
      .slice(-8)
      .map((m) => `${m.role === "user" ? "CLIENTE" : "BOT"}: ${m.content}`)
      .join("\n");
    const r = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          {
            role: "system",
            content:
              "Você resume em UMA frase curta (máx 140 caracteres) o que o cliente quer/precisa que o bot não soube resolver. Seja direto, sem saudação, sem aspas, em português do Brasil.",
          },
          {
            role: "user",
            content: `Cliente: ${opts.customerName}\nInstalação: ${opts.scheduled}\n\nConversa recente:\n${transcript}\n\nResuma o que o cliente está pedindo agora:`,
          },
        ],
      }),
    });
    const j = await r.json();
    const out = j?.choices?.[0]?.message?.content?.trim() || "";
    return out.slice(0, 180) || "Cliente solicitou atendimento humano.";
  } catch (e) {
    console.error("summarize error:", e);
    return "Cliente solicitou atendimento humano.";
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const body = await req.json();
    const installationContactId: string | undefined = body.installation_contact_id;
    const conversationId: string | undefined = body.conversation_id;

    if (!installationContactId || !conversationId) {
      return new Response(
        JSON.stringify({ error: "installation_contact_id e conversation_id obrigatórios" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const { data: contact } = await admin
      .from("installation_contacts")
      .select("id, customer_name, phone, scheduled_at, period, status_contato, last_handoff_notified_at")
      .eq("id", installationContactId)
      .maybeSingle();

    if (!contact) {
      return new Response(JSON.stringify({ error: "contact não encontrado" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Anti-spam: não notifica de novo se já avisou nos últimos 30 min
    if (contact.last_handoff_notified_at) {
      const diff = Date.now() - new Date(contact.last_handoff_notified_at).getTime();
      if (diff < 30 * 60 * 1000) {
        return new Response(
          JSON.stringify({ skipped: "recent_notification", minutes_ago: Math.round(diff / 60000) }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
    }

    const { data: messages } = await admin
      .from("whatsapp_messages")
      .select("role, content, created_at")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: false })
      .limit(10);

    const recent = (messages || []).reverse();
    const lastUserMsg =
      [...recent].reverse().find((m) => m.role === "user")?.content?.slice(0, 250) || "(sem mensagem)";

    const scheduledStr = contact.scheduled_at
      ? new Date(contact.scheduled_at).toLocaleDateString("pt-BR") +
        (contact.period ? ` (${contact.period})` : "")
      : "Sem data";

    const summary = await summarizeWithAI({
      customerName: contact.customer_name || "Cliente",
      scheduled: scheduledStr,
      recentMessages: recent,
    });

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ error: "WhatsApp Cloud não configurado" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results: Array<Record<string, unknown>> = [];
    for (const dest of HANDOFF_NUMBERS) {
      const res = await sendTemplate({
        creds,
        phone: sanitizePhone(dest),
        templateName: TEMPLATE_NAME,
        language: TEMPLATE_LANG,
        variables: [
          contact.customer_name || "Cliente",
          contact.phone || "",
          scheduledStr,
          summary,
          lastUserMsg,
        ],
      });
      results.push({ to: dest, ok: res.ok, status: res.status, error: res.error });
      console.log("[handoff] sent to", dest, "ok=", res.ok, "status=", res.status);
    }

    await admin
      .from("installation_contacts")
      .update({ last_handoff_notified_at: new Date().toISOString() })
      .eq("id", installationContactId);

    return new Response(
      JSON.stringify({ ok: true, summary, results }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("handoff error:", e);
    return new Response(JSON.stringify({ error: String(e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
