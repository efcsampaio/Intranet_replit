const corsHeaders = { "Access-Control-Allow-Origin": "*" };
Deno.serve(async (req) => {
  const TOKEN = Deno.env.get("DEVLEM1_API_TOKEN")!;
  const u = new URL(req.url);
  const ep = u.searchParams.get("ep") || "produto";
  const filter = u.searchParams.get("filter") || "";
  const params: any = { page: "1", rp: "5" };
  if (filter) {
    const [q, v] = filter.split("=");
    params.qtype = q; params.query = v; params.oper = "L";
  }
  const body = new URLSearchParams(params).toString();
  const r = await fetch(`https://sistemak2.com.br/webservice/v1/${ep}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Authorization": `Basic ${btoa(TOKEN)}`,
      "ixcsoft": "listar",
    },
    body,
  });
  const j = await r.json();
  return new Response(JSON.stringify(j, null, 2), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
