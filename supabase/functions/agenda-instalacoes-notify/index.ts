import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const WHATSAPP_ACCESS_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN")!;
const WHATSAPP_PHONE_NUMBER_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID")!;

type Tipo = "confirmacao_24h" | "tecnico_associado" | "tecnico_a_caminho";

function firstName(full: string | null | undefined): string {
  if (!full) return "cliente";
  const part = full.trim().split(/\s+/)[0];
  return part || "cliente";
}

function withCountry(phone: string): string {
  const digits = (phone ?? "").replace(/\D+/g, "");
  if (!digits) return "";
  if (digits.startsWith("55")) return digits;
  return "55" + digits;
}

function buildMessage(
  tipo: Tipo,
  name: string,
  tecnico?: string | null,
  periodo?: string | null,
): string {
  const n = firstName(name);
  const t = tecnico?.trim() || "nosso técnico";
  const p = (periodo && periodo.trim()) || "A confirmar";
  switch (tipo) {
    case "confirmacao_24h":
      return `Olá ${n}! 😊 Aqui é a K2 Network.\nSua instalação está agendada para amanhã no período da ${p}.\nPosso confirmar sua presença?`;
    case "tecnico_associado":
      return `Olá ${n}! O técnico responsável pela sua instalação será ${t} (período da ${p}). Assim que ele estiver a caminho, entraremos em contato. Qualquer dúvida, é só chamar!`;
    case "tecnico_a_caminho":
      return `Olá ${n}! ${t} está a caminho para realizar sua instalação. Em breve chegará até você! 🚀`;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const installation_id: string = body?.installation_id;
    const tipo: Tipo = body?.tipo;

    if (!installation_id || !tipo) {
      return new Response(
        JSON.stringify({ ok: false, error: "installation_id e tipo são obrigatórios" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    if (!["confirmacao_24h", "tecnico_associado", "tecnico_a_caminho"].includes(tipo)) {
      return new Response(
        JSON.stringify({ ok: false, error: "tipo inválido" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
      auth: { persistSession: false },
    });

    const { data: row, error: fetchErr } = await admin
      .from("installation_contacts")
      .select("*")
      .eq("id", installation_id)
      .maybeSingle();

    if (fetchErr || !row) {
      return new Response(
        JSON.stringify({ ok: false, error: "instalação não encontrada" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const message = buildMessage(tipo, row.client_name, row.tecnico_name, (row as any).periodo);
    const to = withCountry(row.phone);

    if (!to) {
      return new Response(
        JSON.stringify({ ok: false, error: "telefone inválido" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Envio Meta Cloud API
    const waRes = await fetch(
      `https://graph.facebook.com/v21.0/${WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to,
          type: "text",
          text: { body: message },
        }),
      },
    );

    const waJson = await waRes.json();
    if (!waRes.ok) {
      console.error("WhatsApp error:", waJson);
      return new Response(
        JSON.stringify({ ok: false, error: `WhatsApp ${waRes.status}`, details: waJson }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Atualizar status
    const update: Record<string, unknown> = {
      whatsapp_sent_at: new Date().toISOString(),
      whatsapp_message: message,
    };
    if (tipo === "confirmacao_24h") {
      update.status_contato = "aguardando";
    }

    await admin
      .from("installation_contacts")
      .update(update)
      .eq("id", installation_id);

    return new Response(
      JSON.stringify({ ok: true, message_sent: message }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("agenda-instalacoes-notify error:", e);
    return new Response(
      JSON.stringify({ ok: false, error: String(e?.message ?? e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
