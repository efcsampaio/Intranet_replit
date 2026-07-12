// Projeção de inadimplência do próximo mês em TÍTULOS a receber (IXC).
//
// Regra:
// - Base do mês M = títulos com data_vencimento no "mês IXC" de M, onde:
//     endM = último dia calendário de M; se cair em fim de semana, rola p/ próximo dia útil.
//     startM = (endM_do_mês_anterior) + 1 dia.
//   (Ex.: Junho/26: 31/05 = domingo → rola p/ 01/06 → start Junho = 02/06; end Junho = 30/06 útil).
// - Filtros: fn_areceber.status = 'A' + cliente_contrato.status = 'A'.
// - Projeção líquida = base(M) - base(M-1)  (subtrai clientes vindos do mês anterior
//   que serão cancelados neste mês, conforme regra de negócio K2Cob).
//
// Query params:
//   ano=YYYY  mes=1..12   (mês alvo da projeção; default = próximo mês em SP)

import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const TOKEN = Deno.env.get("DEVLEM1_API_TOKEN")!;

function pad(n: number) { return String(n).padStart(2, "0"); }
function iso(d: Date) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function isWeekend(d: Date) { const w = d.getDay(); return w === 0 || w === 6; }

function rollForwardBusiness(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  while (isWeekend(x)) x.setDate(x.getDate() + 1);
  return x;
}

function lastDayOfMonthRolled(y: number, m: number): Date {
  // m: 1..12
  const last = new Date(y, m, 0); // dia 0 do mês seguinte = último do mês m
  return rollForwardBusiness(last);
}

function rangeForMonth(y: number, m: number): { from: string; to: string } {
  const end = lastDayOfMonthRolled(y, m);
  const prevY = m === 1 ? y - 1 : y;
  const prevM = m === 1 ? 12 : m - 1;
  const prevEnd = lastDayOfMonthRolled(prevY, prevM);
  const start = new Date(prevEnd);
  start.setDate(start.getDate() + 1);
  return { from: iso(start), to: iso(end) };
}

function saoPauloYearMonth(): { y: number; m: number } {
  const s = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [y, m] = s.split("-").map(Number);
  return { y, m };
}

async function ixcListar(endpoint: string, body: Record<string, string>) {
  const r = await fetch(`https://sistemak2.com.br/webservice/v1${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Authorization": `Basic ${btoa(TOKEN)}`,
      "ixcsoft": "listar",
    },
    body: new URLSearchParams(body).toString(),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`IXC ${endpoint} ${r.status}: ${t.slice(0, 200)}`);
  return JSON.parse(t);
}

async function baseParaMes(from: string, to: string) {
  const grid_param = JSON.stringify([
    { TB: "fn_areceber.data_vencimento", OP: ">=", P: from },
    { TB: "fn_areceber.data_vencimento", OP: "<=", P: to },
    { TB: "fn_areceber.status", OP: "=", P: "A" },
  ]);
  const rp = 1000;
  const titulos: any[] = [];
  let page = 1;
  let total = Number.POSITIVE_INFINITY;
  let pages = 0;
  while (titulos.length < total && pages < 200) {
    const j = await ixcListar("/fn_areceber", {
      qtype: "fn_areceber.id",
      query: "",
      session: "1",
      sortname: "fn_areceber.data_vencimento",
      sortorder: "asc",
      rp: String(rp),
      page: String(page),
      grid_param,
    });
    const regs: any[] = j?.registros ?? [];
    if (pages === 0) {
      const t = parseInt(String(j?.total ?? regs.length), 10);
      total = Number.isFinite(t) && t > 0 ? t : regs.length;
    }
    if (regs.length === 0) break;
    titulos.push(...regs);
    pages++;
    if (regs.length < rp) break;
    page++;
  }

  const contratoEfetivo = (t: any): string => {
    const c = String(t.id_contrato ?? "");
    if (c && c !== "0") return c;
    const a = String(t.id_contrato_avulso ?? "");
    if (a && a !== "0") return a;
    return "";
  };

  const contratoIds = Array.from(new Set(titulos.map(contratoEfetivo).filter(Boolean)));
  const contratoStatus = new Map<string, string>();
  const CHUNK = 100;
  for (let i = 0; i < contratoIds.length; i += CHUNK) {
    const chunk = contratoIds.slice(i, i + CHUNK);
    const gp = JSON.stringify([{ TB: "cliente_contrato.id", OP: "IN", P: chunk.join(",") }]);
    let cp = 1;
    const seen = new Set<string>();
    while (cp <= 20) {
      const j = await ixcListar("/cliente_contrato", {
        qtype: "cliente_contrato.id", query: "", session: "1",
        sortname: "cliente_contrato.id", sortorder: "asc",
        rp: "500", page: String(cp), grid_param: gp,
      });
      const regs: any[] = j?.registros ?? [];
      for (const c of regs) { contratoStatus.set(String(c.id), String(c.status ?? "?")); seen.add(String(c.id)); }
      if (regs.length < 500) break;
      cp++;
    }
    const missing = chunk.filter((id) => !seen.has(id));
    for (const id of missing) {
      const j = await ixcListar("/cliente_contrato", {
        qtype: "cliente_contrato.id", query: id, session: "1",
        sortname: "cliente_contrato.id", sortorder: "asc",
        rp: "10", page: "1",
        grid_param: JSON.stringify([{ TB: "cliente_contrato.id", OP: "=", P: id }]),
      });
      const regs: any[] = j?.registros ?? [];
      if (regs.length > 0) contratoStatus.set(String(regs[0].id), String(regs[0].status ?? "?"));
    }
  }

  let count = 0;
  let valor = 0;
  const clientes = new Set<string>();
  for (const t of titulos) {
    const ct = contratoEfetivo(t);
    if (!ct) continue;
    if (contratoStatus.get(ct) !== "A") continue;
    count++;
    if (t.id_cliente) clientes.add(String(t.id_cliente));
    const v = parseFloat(String(t.valor ?? "0").replace(",", "."));
    if (!isNaN(v)) valor += v;
  }
  return { titulos: count, clientes: clientes.size, valor };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const url = new URL(req.url);
    const now = saoPauloYearMonth();
    const ano = parseInt(url.searchParams.get("ano") ?? String(now.y), 10);
    const mes = parseInt(url.searchParams.get("mes") ?? String(now.m + 1 > 12 ? 1 : now.m + 1), 10);

    const prevY = mes === 1 ? ano - 1 : ano;
    const prevM = mes === 1 ? 12 : mes - 1;

    const rangeTarget = rangeForMonth(ano, mes);
    const rangePrev = rangeForMonth(prevY, prevM);

    const [target, prev] = await Promise.all([
      baseParaMes(rangeTarget.from, rangeTarget.to),
      baseParaMes(rangePrev.from, rangePrev.to),
    ]);

    const projecao_titulos = Math.max(0, target.titulos - prev.titulos);
    const projecao_valor = Math.max(0, target.valor - prev.valor);

    return new Response(JSON.stringify({
      ano, mes,
      range_target: rangeTarget,
      range_prev: rangePrev,
      target,
      prev,
      projecao_titulos,
      projecao_valor,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
