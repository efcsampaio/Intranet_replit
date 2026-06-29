// Probe endpoints IXC para acionar "Aguardando Assinatura" em um contrato.
// POST { ixc_contrato_id }
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const IXC_BASE = "https://sistemak2.com.br/webservice/v1";

async function call(token: string, method: string, path: string, body: any, ixcHeader?: string) {
  const headers: Record<string, string> = {
    "Authorization": `Basic ${btoa(token)}`,
    "Content-Type": "application/json",
  };
  if (ixcHeader) headers["ixcsoft"] = ixcHeader;
  const r = await fetch(`${IXC_BASE}${path}`, {
    method, headers, body: body == null ? undefined : JSON.stringify(body),
  });
  const txt = await r.text();
  let parsed: any = null; try { parsed = JSON.parse(txt); } catch {}
  return { path, method, ixcHeader, status: r.status, body: (parsed ?? txt).toString?.().slice?.(0, 400) ?? parsed };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || Deno.env.get("IXC_API_TOKEN")!;
  const { ixc_contrato_id } = await req.json();
  const id = String(ixc_contrato_id);
  const attempts: any[] = [];
  // Candidate endpoints / payload shapes
  const candidates: Array<[string, string, any, string?]> = [
    ["POST", `/aguardando_assinatura`, { id }],
    ["POST", `/aguardando_assinatura`, { id_contrato: id }],
    ["POST", `/cliente_contrato_aguardando_assinatura`, { id }],
    ["POST", `/cliente_contrato`, { id, acao: "aguardando_assinatura" }, "aguardando_assinatura"],
    ["POST", `/cliente_contrato/${id}`, { acao: "aguardando_assinatura" }, "aguardando_assinatura"],
    ["POST", `/cliente_contrato`, { id }, "aguardando_assinatura"],
    ["POST", `/cliente_contrato_acesso`, { id_cliente_contrato: id, status_internet: "AA" }],
    ["POST", `/alteracao_status_acesso`, { id_cliente_contrato: id, acao: "aguardando_assinatura" }],
    ["POST", `/rotina_aguardando_assinatura`, { id_cliente_contrato: id }],
  ];
  for (const [m, p, b, h] of candidates) {
    try { attempts.push(await call(TOKEN, m, p, b, h)); }
    catch (e: any) { attempts.push({ path: p, error: e?.message ?? String(e) }); }
  }
  return new Response(JSON.stringify({ attempts }, null, 2), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
