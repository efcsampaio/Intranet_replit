// Consulta contas a receber no IXC por intervalo de data_vencimento.
// Filtros: status='A' (a receber) e cliente_contrato.status='A' (contrato ativo).
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

async function ixcListar(token: string, endpoint: string, body: Record<string, string>) {
  const params = new URLSearchParams(body);
  const r = await fetch(`https://sistemak2.com.br/webservice/v1${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Authorization": `Basic ${btoa(token)}`,
      "ixcsoft": "listar",
    },
    body: params.toString(),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`IXC ${endpoint} ${r.status}: ${t.substring(0, 200)}`);
  return JSON.parse(t);
}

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
  ]);

  const rp = 1000;
  const titulos: any[] = [];
  const statusCount: Record<string, number> = {};
  let page = 1;
  let totalReg = Number.POSITIVE_INFINITY;
  let pages = 0;

  while (titulos.length < totalReg && pages < 200) {
    const j = await ixcListar(TOKEN, "/fn_areceber", {
      qtype: "fn_areceber.id",
      query: "",
      session: "1",
      sortname: "fn_areceber.data_vencimento",
      sortorder: "asc",
      rp: String(rp),
      page: String(page),
      grid_param,
    });
    const registros: any[] = j?.registros ?? [];
    if (pages === 0) {
      const t = parseInt(String(j?.total ?? registros.length), 10);
      totalReg = Number.isFinite(t) && t > 0 ? t : registros.length;
    }
    if (registros.length === 0) break;
    for (const t of registros) {
      titulos.push(t);
      const s = String(t.status ?? "?");
      statusCount[s] = (statusCount[s] ?? 0) + 1;
    }
    pages++;
    if (registros.length < rp) break;
    page++;
  }

  // Contrato efetivo do título = id_contrato ou id_contrato_avulso (0/empty = sem contrato)
  const contratoEfetivo = (t: any): string => {
    const c = String(t.id_contrato ?? "");
    if (c && c !== "0") return c;
    const a = String(t.id_contrato_avulso ?? "");
    if (a && a !== "0") return a;
    return "";
  };
  const contratoIds = Array.from(new Set(titulos.map(contratoEfetivo).filter(Boolean)));
  const contratoStatus = new Map<string, string>();
  const chunkSize = 100;

  const fetchChunk = async (chunk: string[]) => {
    const gp = JSON.stringify([{ TB: "cliente_contrato.id", OP: "IN", P: chunk.join(",") }]);
    let cp = 1;
    const seen = new Set<string>();
    while (cp <= 20) {
      const j = await ixcListar(TOKEN, "/cliente_contrato", {
        qtype: "cliente_contrato.id", query: "", session: "1",
        sortname: "cliente_contrato.id", sortorder: "asc",
        rp: "500", page: String(cp), grid_param: gp,
      });
      const regs: any[] = j?.registros ?? [];
      for (const c of regs) { contratoStatus.set(String(c.id), String(c.status ?? "?")); seen.add(String(c.id)); }
      if (regs.length < 500) break;
      cp++;
    }
    return seen;
  };

  for (let i = 0; i < contratoIds.length; i += chunkSize) {
    const chunk = contratoIds.slice(i, i + chunkSize);
    let seen = await fetchChunk(chunk);
    // Retry missing individually (IXC IN pode omitir alguns silenciosamente)
    const missing = chunk.filter((id) => !seen.has(id));
    for (const id of missing) {
      const j = await ixcListar(TOKEN, "/cliente_contrato", {
        qtype: "cliente_contrato.id", query: id, session: "1",
        sortname: "cliente_contrato.id", sortorder: "asc",
        rp: "10", page: "1",
        grid_param: JSON.stringify([{ TB: "cliente_contrato.id", OP: "=", P: id }]),
      });
      const regs: any[] = j?.registros ?? [];
      if (regs.length > 0) contratoStatus.set(String(regs[0].id), String(regs[0].status ?? "?"));
      else contratoStatus.set(id, "NOTFOUND");
    }
  }

  const clientes = new Set<string>();
  let count = 0;
  let valorTotal = 0;
  const dropByStatus: Record<string, number> = {};
  const droppedIds: string[] = [];
  const keptIds: string[] = [];
  for (const t of titulos) {
    const ct = contratoEfetivo(t);
    if (!ct) {
      dropByStatus["SEM_CONTRATO"] = (dropByStatus["SEM_CONTRATO"] ?? 0) + 1;
      droppedIds.push(String(t.id));
      continue;
    }
    const cst = contratoStatus.get(ct) ?? "MISSING";
    if (cst !== "A") {
      dropByStatus[cst] = (dropByStatus[cst] ?? 0) + 1;
      droppedIds.push(String(t.id));
      continue;
    }
    count++;
    keptIds.push(String(t.id));
    if (t.id_cliente) clientes.add(String(t.id_cliente));
    const v = parseFloat(String(t.valor ?? "0").replace(",", "."));
    if (!isNaN(v)) valorTotal += v;
  }

  const debug = u.searchParams.get("debug") === "1";
  return new Response(JSON.stringify({
    from, to,
    titulos_status_A_bruto: titulos.length,
    contratos_unicos: contratoIds.length,
    titulos: count,
    clientes_unicos: clientes.size,
    valor_total: valorTotal,
    status_breakdown_bruto: statusCount,
    drop_por_status_contrato: dropByStatus,
    pages,
    ...(debug ? { keptIds, droppedIds } : {}),
  }, null, 2), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
});
