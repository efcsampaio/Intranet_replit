// Teste manual: envia template Sorte em Dia (persona Isabela) para uma lista
// de números fixos da equipe, usando a WABA nova (WHATSAPP_LEMBRETE_*).
import { getLembreteCredentials, sendTemplate } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const TEMPLATE_NAME = Deno.env.get("LEMBRETE_D1_TEMPLATE") || "k2_isabela_lembrete_d1";
const TEMPLATE_LANG = Deno.env.get("LEMBRETE_D1_TEMPLATE_LANG") || "pt_BR";

const EQUIPE = [
  { nome: "Edson",   phone: "5511981969605" },
  { nome: "Cleyton", phone: "5511992497924" },
  { nome: "Janiel",  phone: "5511963611460" },
];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const creds = getLembreteCredentials();
  if (!creds) {
    return new Response(JSON.stringify({
      error: "credenciais ausentes",
      hint: "WHATSAPP_LEMBRETE_ACCESS_TOKEN e WHATSAPP_LEMBRETE_PHONE_ID precisam estar setados",
    }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const results: any[] = [];
  for (const p of EQUIPE) {
    const res = await sendTemplate({
      creds,
      phone: p.phone,
      templateName: TEMPLATE_NAME,
      language: TEMPLATE_LANG,
      variables: [p.nome],
    });
    results.push({
      nome: p.nome,
      phone: p.phone,
      ok: res.ok,
      status: res.status,
      messageId: res.messageId,
      error: res.error,
      meta: res.response?.error ?? undefined,
    });
  }

  return new Response(
    JSON.stringify({ ok: true, template: TEMPLATE_NAME, phone_id: creds.phoneNumberId, results }, null, 2),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
