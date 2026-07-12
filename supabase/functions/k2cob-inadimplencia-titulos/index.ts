// Projeção de inadimplência do próximo mês em TÍTULOS a receber (IXC).
//
// Estratégia CPU-safe:
//   - Sempre retornamos IMEDIATAMENTE o payload salvo em cache (k2cob_inadimplencia_titulos_cache).
//   - Se o cache está velho (> 3h) ou não existe, disparamos a recomputação em background
//     via EdgeRuntime.waitUntil. Assim uma requisição do frontend nunca estoura CPU.
//   - Se não há cache algum, computamos inline (primeira vez).
//
// Regra de janela do "mês IXC":
//   endM = último dia calendário; rola p/ próximo dia útil se cair em fim de semana.
//   startM = endM_do_mês_anterior + 1 dia.
// Projeção líquida = base(mes) - base(mes-1) em fn_areceber status=A + contrato ativo.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const TOKEN = Deno.env.get("DEVLEM1_API_TOKEN")!;
const CACHE_TTL_MS = 3 * 60 * 60 * 1000; // 3h

function pad(n: number) { return String(n).padStart(2, "0"); }
function iso(d: Date) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function isWeekend(d: Date) { const w = d.getDay(); return w === 0 || w === 6; }
function rollForwardBusiness(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  while (isWeekend(x)) x.setDate(x.getDate() + 1);
  return x;
}
function lastDayOfMonthRolled(y: number, m: number): Date {
  return rollForwardBusiness(new Date(y, m, 0));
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

async function computePayload(ano: number, mes: number) {
  const prevY = mes === 1 ? ano - 1 : ano;
  const prevM = mes === 1 ? 12 : mes - 1;
  const rangeTarget = rangeForMonth(ano, mes);
  const rangePrev = rangeForMonth(prevY, prevM);

  // Sequencial para reduzir pressão momentânea de CPU (JSON.parse de 1000+ registros).
  const target = await baseParaMes(rangeTarget.from, rangeTarget.to);
  const prev = await baseParaMes(rangePrev.from, rangePrev.to);

  return {
    ano, mes,
    range_target: rangeTarget,
    range_prev: rangePrev,
    target,
    prev,
    projecao_titulos: Math.max(0, target.titulos - prev.titulos),
    projecao_valor: Math.max(0, target.valor - prev.valor),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const url = new URL(req.url);
    const nowSp = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date());
    const [ySp, mSp] = nowSp.split("-").map(Number);
    const ano = parseInt(url.searchParams.get("ano") ?? String(ySp), 10);
    const mes = parseInt(url.searchParams.get("mes") ?? String(mSp + 1 > 12 ? 1 : mSp + 1), 10);
    const force = url.searchParams.get("force") === "1";

    const supa = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // 1) tentar cache
    const { data: cached } = await supa
      .from("k2cob_inadimplencia_titulos_cache")
      .select("payload, updated_at")
      .eq("ano", ano).eq("mes", mes).maybeSingle();

    const cacheAgeMs = cached ? Date.now() - new Date(cached.updated_at).getTime() : Infinity;
    const stale = cacheAgeMs > CACHE_TTL_MS;

    // 2) se cache existe: retornar imediato. Se stale (ou force), agendar refresh em bg.
    if (cached && !force) {
      if (stale) {
        // @ts-ignore - EdgeRuntime global disponível no Deno Deploy Supabase
        EdgeRuntime.waitUntil((async () => {
          try {
            const fresh = await computePayload(ano, mes);
            await supa.from("k2cob_inadimplencia_titulos_cache")
              .upsert({ ano, mes, payload: fresh, updated_at: new Date().toISOString() });
          } catch (e) {
            console.error("bg refresh error", e);
          }
        })());
      }
      return new Response(JSON.stringify({
        ...(cached.payload as Record<string, unknown>),
        _cache: { updated_at: cached.updated_at, stale },
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // 3) sem cache: computar inline (uma única vez); salvar; retornar
    const fresh = await computePayload(ano, mes);
    await supa.from("k2cob_inadimplencia_titulos_cache")
      .upsert({ ano, mes, payload: fresh, updated_at: new Date().toISOString() });

    return new Response(JSON.stringify({ ...fresh, _cache: { updated_at: new Date().toISOString(), stale: false } }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
