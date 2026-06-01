// Probe IXC PIX endpoints — temporary debug helper
import "https://deno.land/x/xhr@0.1.0/mod.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";

async function ixcPost(token: string, endpoint: string, payload: Record<string, string>, listar = false) {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(token)}`,
  };
  if (listar) headers["ixcsoft"] = "listar";
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) params.append(k, v);
  const res = await fetch(`${IXC_BASE_URL}/${endpoint}`, {
    method: "POST",
    headers,
    body: params.toString(),
  });
  const text = await res.text();
  return { status: res.status, body: text.slice(0, 2000) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const token = Deno.env.get("DEVLEM1_API_TOKEN") || "";
  const { tituloId = "1829609", endpoint } = await req.json().catch(() => ({}));

  const endpoints = endpoint ? [endpoint] : [
    "gera_pix",
    "gerar_cobranca_pix",
    "pix_cobranca_avulsa",
    "boleto_hibrido",
    "gera_link_pix",
    "carteira_cobranca_pix",
    "pix_avulso",
    "fn_areceber_pix_hibrido",
    "gera_pix_hibrido",
    "fn_pix",
    "fn_pix_envio",
    "fn_pix_recebimentos",
    "consulta_pix",
    "pix_qrcode",
    "imprime_pix",
    "envio_pix",
  ];

  const results: Record<string, any> = {};
  for (const ep of endpoints) {
    try {
      // for fn_areceber detail try GET-style with id
      const payload = ep === "fn_areceber" ? { qtype: "fn_areceber.id", query: String(tituloId), oper: "=", page: "1", rp: "1" } : { id: String(tituloId) };
      const listar = ep === "fn_areceber";
      results[ep] = await ixcPost(token, ep, payload, listar);
    } catch (e) {
      results[ep] = { error: (e as Error).message };
    }
  }
  return new Response(JSON.stringify(results, null, 2), { headers: { ...corsHeaders, "content-type": "application/json" } });
});
