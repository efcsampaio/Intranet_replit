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
    "get_pix",
    "gerar_pix",
    "fn_areceber_gerar_pix",
    "gerar_link_pix",
    "pix_emv",
    "fn_areceber_pix",
    "boleto_pix",
    "fn_areceber",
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
