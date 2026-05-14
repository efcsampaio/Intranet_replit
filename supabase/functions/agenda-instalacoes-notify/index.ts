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

type Tipo = "confirmacao_24h" | "confirmacao_reforco" | "tecnico_associado" | "tecnico_a_caminho";

const TEMPLATE_LANGUAGE = "pt_BR";

const TEMPLATE_BY_TIPO: Record<Tipo, string> = {
  confirmacao_24h: "k2_cecilia_confirmacao_direta",
  confirmacao_reforco: "k2_cecilia_confirmacao_reforco",
  tecnico_associado: "k2_cecilia_pre_confirmacao",
  tecnico_a_caminho: "k2_cecilia_tecnico_a_caminho",
};

// Texto-prévia (espelha o conteúdo aprovado dos templates na Meta).
// Usado apenas para registro no histórico interno (whatsapp_message).
function renderPreview(tipo: Tipo, vars: { nome: string; data: string; periodo: string; tecnico: string }): string {
  if (tipo === "confirmacao_24h") {
    return `Olá, ${vars.nome}! Aqui é a Cecília da K2 Network 💙\n\nSua instalação está agendada para *${vars.data}* no período da *${vars.periodo}*.\n\nVocê confirma a instalação nesse horário? Responda com *SIM* para confirmar ou *REAGENDAR* se precisar de outra data.`;
  }
  if (tipo === "confirmacao_reforco") {
    return `Olá, ${vars.nome}! Aqui é a Cecília da K2 Network 💙\n\nDesculpe a insistência! Ainda não recebemos sua confirmação para a instalação de *${vars.data}* no período da *${vars.periodo}*.\n\nÉ muito importante confirmarmos para que nosso técnico se prepare corretamente. Responda com *SIM* para confirmar ou *REAGENDAR* se precisar de outra data.`;
  }
  if (tipo === "tecnico_associado") {
    return `Olá, ${vars.nome}! Aqui é a Cecília da K2 Network 💙\n\nJá separamos um técnico para a sua instalação no dia *${vars.data}*, período da *${vars.periodo}*.\n\nEm breve confirmaremos os últimos detalhes com você.`;
  }
  return `Olá, ${vars.nome}! Aqui é a Cecília da K2 Network 💙\n\nO técnico *${vars.tecnico}* já está a caminho do seu endereço no período da *${vars.periodo}*.\n\nQualquer coisa, é só me chamar por aqui!`;
}

function withCountry(phone: string): string {
  const digits = (phone ?? "").replace(/\D+/g, "");
  if (!digits) return "";
  if (digits.startsWith("55")) return digits;
  return "55" + digits;
}

function formatData(s: string): string {
  if (!s || s.length < 10) return "em breve";
  return s.slice(0, 10).split("-").reverse().join("/");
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
    if (!["confirmacao_24h", "confirmacao_reforco", "tecnico_associado", "tecnico_a_caminho"].includes(tipo)) {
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

    const nome = row.client_name ?? "cliente";
    const data = formatData(row.scheduled_at);
    // "Qualquer" no IXC = sem preferência de horário → enviado como "livre"
    // para que o template do WhatsApp leia "no período da livre".
    const periodoRaw = (row as any).periodo ?? "A confirmar";
    const periodo = String(periodoRaw).trim().toLowerCase().startsWith("qualquer")
      ? "livre"
      : periodoRaw;
    const tecnico = row.tecnico_name ?? "nosso técnico";

    const to = withCountry(row.phone);
    if (!to) {
      return new Response(
        JSON.stringify({ ok: false, error: "telefone inválido" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const templateName = TEMPLATE_BY_TIPO[tipo];
    let parameters: Array<{ type: "text"; text: string }>;

    if (tipo === "tecnico_a_caminho") {
      parameters = [
        { type: "text", text: nome },
        { type: "text", text: tecnico },
        { type: "text", text: periodo },
      ];
    } else {
      // confirmacao_24h, confirmacao_reforco e tecnico_associado
      parameters = [
        { type: "text", text: nome },
        { type: "text", text: data },
        { type: "text", text: periodo },
      ];
    }

    const payload = {
      messaging_product: "whatsapp",
      to,
      type: "template",
      template: {
        name: templateName,
        language: { code: TEMPLATE_LANGUAGE },
        components: [
          {
            type: "body",
            parameters,
          },
        ],
      },
    };

    const waRes = await fetch(
      `https://graph.facebook.com/v21.0/${WHATSAPP_PHONE_NUMBER_ID}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${WHATSAPP_ACCESS_TOKEN}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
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

    const messageSummary = renderPreview(tipo, { nome, data, periodo, tecnico });

    const update: Record<string, unknown> = {
      whatsapp_sent_at: new Date().toISOString(),
      whatsapp_message: messageSummary,
    };
    if (tipo === "confirmacao_24h") {
      update.status_contato = "aguardando";
    }

    await admin
      .from("installation_contacts")
      .update(update)
      .eq("id", installation_id);

    return new Response(
      JSON.stringify({ ok: true, template: templateName, parameters }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("agenda-instalacoes-notify error:", e);
    return new Response(
      JSON.stringify({ ok: false, error: String((e as any)?.message ?? e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
