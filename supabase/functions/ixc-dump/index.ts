// Dump campos do registro IXC
const corsHeaders = { "Access-Control-Allow-Origin": "*" };
Deno.serve(async (req) => {
  const { id } = await req.json();
  const TOKEN = Deno.env.get("DEVLEM1_API_TOKEN")!;
  const params = new URLSearchParams({ qtype: "cliente_contrato.id", query: String(id), oper: "=", page: "1", rp: "1" });
  const r = await fetch("https://sistemak2.com.br/webservice/v1/cliente_contrato", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Authorization": `Basic ${btoa(TOKEN)}`,
      "ixcsoft": "listar",
    },
    body: params.toString(),
  });
  const j = await r.json();
  return new Response(JSON.stringify(j.registros?.[0] ?? j, null, 2), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
