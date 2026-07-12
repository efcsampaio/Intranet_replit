// Consulta contas a receber no IXC por intervalo de data_vencimento.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const TOKEN = Deno.env.get("DEVLEM1_API_TOKEN")!;
  const u = new URL(req.url);
  const from = u.searchParams.get("from") || "2026-06-02";
  const to = u.searchParams.get("to") || "2026-06-30";

  const grid_param = JSON.stringify([
    { TB: "fn_areceber.data_vencimento", OP: ">=", P: from },
    { TB: "fn_areceber.data_vencimento", OP: "<=", P: to },
    { TB: "fn_areceber.status", OP: "=", P: "A" },
    { TB: "cliente_contrato.status", OP: "=", P: "A" },
  ]);

  const clientes = new Set<string>();
  let total = 0;
  let page = 1;
  const rp = 500;
  let pages = 0;
  const statusCount: Record<string, number> = {};
  let valorTotal = 0;

  while (true) {
    const body = new URLSearchParams({
      page: String(page),
      rp: String(rp),
      sortname: "fn_areceber.data_vencimento",
      sortorder: "asc",
      grid_param,
    }).toString();

    const r = await fetch("https://sistemak2.com.br/webservice/v1/fn_areceber", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "Authorization": `Basic ${btoa(TOKEN)}`,
        "ixcsoft": "listar",
      },
      body,
    });
    const j: any = await r.json();
    const registros: any[] = j?.registros ?? [];
    if (registros.length === 0) break;
    for (const t of registros) {
      total++;
      if (t.id_cliente) clientes.add(String(t.id_cliente));
      const s = String(t.status ?? "?");
      statusCount[s] = (statusCount[s] ?? 0) + 1;
      const v = parseFloat(String(t.valor ?? "0").replace(",", "."));
      if (!isNaN(v)) valorTotal += v;
    }
    pages++;
    const totalReg = Number(j?.total ?? 0);
    if (registros.length < rp) break;
    if (total >= totalReg) break;
    page++;
    if (pages > 200) break;
  }

  return new Response(JSON.stringify({
    from, to,
    titulos: total,
    clientes_unicos: clientes.size,
    valor_total: valorTotal,
    status_breakdown: statusCount,
    pages,
  }, null, 2), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
});
