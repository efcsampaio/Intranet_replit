// Teste manual: envia template Sorte em Dia (persona Isabela) para uma lista
// de números fixos da equipe, usando a WABA nova (WHATSAPP_LEMBRETE_*).
import { getLembreteCredentials } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const GRAPH_VERSION = "v21.0";
const TEMPLATE_NAME = Deno.env.get("LEMBRETE_D1_TEMPLATE") || "k2_isabela_lembrete_d1";
const TEMPLATE_LANG = Deno.env.get("LEMBRETE_D1_TEMPLATE_LANG") || "pt_BR";
const VIDEO_HANDLE = Deno.env.get("WHATSAPP_LEMBRETE_VIDEO_ID") || "";
const VIDEO_URL = Deno.env.get("WHATSAPP_LEMBRETE_VIDEO_URL") || "";

const EQUIPE = [
  { nome: "Edson",   phone: "5511981969605" },
  { nome: "Cleyton", phone: "5511992497924" },
  { nome: "Janiel",  phone: "5511963611460" },
];

async function sendOne(creds: { token: string; phoneNumberId: string }, nome: string, phone: string) {
  const components: Array<Record<string, unknown>> = [];
  if (VIDEO_HANDLE) {
    components.push({ type: "header", parameters: [{ type: "video", video: { id: VIDEO_HANDLE } }] });
  } else if (VIDEO_URL) {
    components.push({ type: "header", parameters: [{ type: "video", video: { link: VIDEO_URL } }] });
  }
  components.push({ type: "body", parameters: [{ type: "text", text: nome }] });

  const body = {
    messaging_product: "whatsapp",
    to: phone,
    type: "template",
    template: { name: TEMPLATE_NAME, language: { code: TEMPLATE_LANG }, components },
  };
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${creds.phoneNumberId}/messages`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${creds.token}` },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, messageId: json?.messages?.[0]?.id, meta: json?.error };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const creds = getLembreteCredentials();
  if (!creds) {
    return new Response(JSON.stringify({ error: "credenciais ausentes" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  const results: any[] = [];
  for (const p of EQUIPE) {
    const r = await sendOne(creds, p.nome, p.phone);
    results.push({ nome: p.nome, phone: p.phone, ...r });
  }

  return new Response(
    JSON.stringify({
      ok: true,
      template: TEMPLATE_NAME,
      phone_id: creds.phoneNumberId,
      header_mode: VIDEO_HANDLE ? "id" : VIDEO_URL ? "link" : "none",
      results,
    }, null, 2),
    { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});

