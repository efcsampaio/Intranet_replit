// Desbloqueio de confiança via API oficial IXC.
// Conforme suporte IXC (Manuel): POST /webservice/v1/desbloqueio_confianca
// com body JSON { "id": "<id_contrato>" }.
// POST { ixc_contrato_id: "59098" }
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const IXC_BASE = "https://sistemak2.com.br/webservice/v1";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const token = Deno.env.get("DEVLEM1_API_TOKEN") || Deno.env.get("IXC_API_TOKEN") || "";
    if (!token) return json({ ok: false, error: "missing_ixc_api_token" }, 400);

    const body = await req.json().catch(() => ({}));
    const id = String(body?.ixc_contrato_id ?? body?.id ?? "").trim();
    if (!id) return json({ ok: false, error: "missing_ixc_contrato_id" }, 400);

    const res = await fetch(`${IXC_BASE}/desbloqueio_confianca`, {
      method: "POST",
      headers: {
        "Authorization": `Basic ${btoa(token)}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ id }),
    });
    const text = await res.text();
    let parsed: any = null;
    try { parsed = JSON.parse(text); } catch { /* raw */ }

    const success = parsed?.type === "success" ||
      /sucesso|liberad|desbloque/i.test(String(parsed?.message || ""));

    return json({
      ok: success,
      status: res.status,
      ixc_contrato_id: id,
      response: parsed ?? text.slice(0, 1500),
    }, success ? 200 : 200);
  } catch (e) {
    return json({ ok: false, error: (e as Error).message }, 500);
  }
});

function json(data: unknown, status: number) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
