// renovacao-count-ixc
// Retorna a contagem OFICIAL de renovações direto do IXC, espelhando o filtro
// da dashboard "Evolução de contratos": Data renovação no período,
// status_contrato ∈ (A=Ativo, I=Inativo, N=Negativado),
// status_acesso ∈ (A, CM, CA, FA) — exclui AS (Aguardando Assinatura).
//
// GET/POST body: { }  → retorna { hoje, mes, mes_ref, hoje_ref }
// Fonte de verdade para os cards "Renovados hoje" / "Renovados no mês".

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";

async function ixcQuery(token: string, dataIni: string, dataFim: string, rp = 1): Promise<any> {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(token)}`,
    ixcsoft: "listar",
  };
  const payload: Record<string, string> = {
    qtype: "cliente_contrato.data_renovacao",
    query: dataIni,
    oper: ">=",
    page: "1",
    rp: String(rp),
    sortname: "cliente_contrato.id",
    sortorder: "asc",
    grid_param: JSON.stringify([
      { TB: "cliente_contrato.data_renovacao", OP: "<=", P: dataFim },
      { TB: "cliente_contrato.status", OP: "IN", P: "'A','I','N'" },
      { TB: "cliente_contrato.status_internet", OP: "IN", P: "'A','CM','CA','FA'" },
    ]),
  };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) params.append(k, v);
  const res = await fetch(`${IXC_BASE_URL}/cliente_contrato`, {
    method: "POST", headers, body: params.toString(),
  });
  const text = await res.text();
  try { return JSON.parse(text); } catch {
    throw new Error(`IXC non-json (${res.status}): ${text.slice(0, 200)}`);
  }
}

async function ixcCount(token: string, dataIni: string, dataFim: string): Promise<number> {
  const json = await ixcQuery(token, dataIni, dataFim, 1);
  const total = Number(json?.total ?? 0);
  return Number.isFinite(total) ? total : 0;
}

function todayInSP(): string {
  // TZ America/Sao_Paulo (UTC-3, sem DST hoje)
  return new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
function firstDayOfMonthSP(): string {
  return todayInSP().slice(0, 7) + "-01";
}
function lastDayOfMonthSP(): string {
  const [y, m] = todayInSP().split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate(); // dia 0 do próximo mês = último do atual
  return `${todayInSP().slice(0, 7)}-${String(last).padStart(2, "0")}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || Deno.env.get("IXC_API_TOKEN");
    if (!IXC_TOKEN) {
      return new Response(JSON.stringify({ error: "ixc_token_missing" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Parse optional custom range
    let body: any = {};
    if (req.method === "POST") {
      try { body = await req.json(); } catch { body = {}; }
    }
    const customIni = typeof body?.data_ini === "string" ? body.data_ini.slice(0, 10) : null;
    const customFim = typeof body?.data_fim === "string" ? body.data_fim.slice(0, 10) : null;

    const hoje = todayInSP();
    const inicioMes = firstDayOfMonthSP();
    const fimMes = lastDayOfMonthSP();

    const tasks: Promise<number>[] = [
      ixcCount(IXC_TOKEN, hoje, hoje),
      ixcCount(IXC_TOKEN, inicioMes, fimMes),
    ];
    if (customIni && customFim) tasks.push(ixcCount(IXC_TOKEN, customIni, customFim));

    const results = await Promise.all(tasks);
    const [hojeCount, mesCount, periodoCount] = results;

    async function fetchList(ini: string, fim: string) {
      const acc: any[] = [];
      // paginate up to 5 pages of 200 (covers 1000 renewals in period; enough for any single month)
      for (let page = 1; page <= 5; page++) {
        const headers: Record<string, string> = {
          "Content-Type": "application/x-www-form-urlencoded",
          Authorization: `Basic ${btoa(IXC_TOKEN)}`,
          ixcsoft: "listar",
        };
        const payload: Record<string, string> = {
          qtype: "cliente_contrato.data_renovacao",
          query: ini,
          oper: ">=",
          page: String(page),
          rp: "200",
          sortname: "cliente_contrato.id",
          sortorder: "asc",
          grid_param: JSON.stringify([
            { TB: "cliente_contrato.data_renovacao", OP: "<=", P: fim },
            { TB: "cliente_contrato.status", OP: "IN", P: "'A','I','N'" },
            { TB: "cliente_contrato.status_internet", OP: "IN", P: "'A','CM','CA','FA'" },
          ]),
        };
        const params = new URLSearchParams();
        for (const [k, v] of Object.entries(payload)) params.append(k, v);
        const res = await fetch(`${IXC_BASE_URL}/cliente_contrato`, {
          method: "POST", headers, body: params.toString(),
        });
        const json = await res.json().catch(() => ({}));
        const regs = Array.isArray(json?.registros) ? json.registros : [];
        if (!regs.length) break;
        for (const r of regs) {
          acc.push({
            id: String(r.id),
            id_cliente: r.id_cliente ? String(r.id_cliente) : null,
            status: r.status,
            status_internet: r.status_internet,
            data_renovacao: r.data_renovacao,
            contrato: r.contrato,
          });
        }
        if (regs.length < 200) break;
      }
      return acc;
    }

    let hojeList: any[] | undefined;
    let periodoList: any[] | undefined;
    if (body?.list_hoje === true) hojeList = await fetchList(hoje, hoje);
    if (body?.list_periodo === true && customIni && customFim) periodoList = await fetchList(customIni, customFim);

    return new Response(JSON.stringify({
      ok: true,
      hoje: hojeCount,
      mes: mesCount,
      periodo: periodoCount ?? null,
      hoje_ref: hoje,
      mes_ref: `${inicioMes}..${fimMes}`,
      periodo_ref: customIni && customFim ? `${customIni}..${customFim}` : null,
      hoje_list: hojeList,
      periodo_list: periodoList,
      filtros: {
        status_contrato: ["Ativo", "Inativo", "Negativado"],
        status_acesso: ["A", "CM", "CA", "FA"],
        excluidos: ["Aguardando assinatura (AS)"],
      },
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("[renovacao-count-ixc] error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
