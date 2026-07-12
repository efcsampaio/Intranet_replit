// Projeção de inadimplência (títulos) - CPU-safe via cache por mês.
//
// Estratégia:
//  - Cache POR MÊS em k2cob_ixc_mes_cache (base bruta do IXC de UM mês).
//  - Cache do resultado combinado em k2cob_inadimplencia_titulos_cache.
//  - GET default: monta projeção a partir dos 2 meses cacheados. Se falta
//    algum, dispara self-invocações em background (?scope=month) e retorna
//    o cache combinado antigo (ou parcial com base(prev)-vazia).
//  - GET ?scope=month&ano=&mes=: computa UM único mês (metade do trabalho)
//    e salva em k2cob_ixc_mes_cache. Fica bem dentro do limite de CPU.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const TOKEN = Deno.env.get("DEVLEM1_API_TOKEN")!;
const SUPA_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MES_TTL_MS = 3 * 60 * 60 * 1000;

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
  let page = 1, total = Number.POSITIVE_INFINITY, pages = 0;
  while (titulos.length < total && pages < 200) {
    const j = await ixcListar("/fn_areceber", {
      qtype: "fn_areceber.id", query: "", session: "1",
      sortname: "fn_areceber.data_vencimento", sortorder: "asc",
      rp: String(rp), page: String(page), grid_param,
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

  let count = 0, valor = 0;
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

function triggerMonthCompute(ano: number, mes: number) {
  // fire-and-forget self invocation p/ o modo scope=month
  const url = `${SUPA_URL}/functions/v1/k2cob-inadimplencia-titulos?scope=month&ano=${ano}&mes=${mes}`;
  fetch(url, { headers: { Authorization: `Bearer ${SERVICE}`, apikey: SERVICE } })
    .then((r) => r.text()).catch((e) => console.error("trigger fail", ano, mes, e));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const url = new URL(req.url);
    const supa = createClient(SUPA_URL, SERVICE);

    const nowSp = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date());
    const [ySp, mSp] = nowSp.split("-").map(Number);
    const scope = url.searchParams.get("scope");

    // ---------- MODO: um único mês ----------
    if (scope === "month") {
      const ano = parseInt(url.searchParams.get("ano") ?? String(ySp), 10);
      const mes = parseInt(url.searchParams.get("mes") ?? String(mSp), 10);
      const range = rangeForMonth(ano, mes);
      const base = await baseParaMes(range.from, range.to);
      const payload = { ano, mes, range, base };
      await supa.from("k2cob_ixc_mes_cache").upsert({
        ano, mes, payload, updated_at: new Date().toISOString(),
      });
      return new Response(JSON.stringify(payload), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---------- MODO: projeção combinada ----------
    const ano = parseInt(url.searchParams.get("ano") ?? String(ySp), 10);
    const mes = parseInt(url.searchParams.get("mes") ?? String(mSp + 1 > 12 ? 1 : mSp + 1), 10);
    const prevY = mes === 1 ? ano - 1 : ano;
    const prevM = mes === 1 ? 12 : mes - 1;

    const { data: mesRows } = await supa
      .from("k2cob_ixc_mes_cache")
      .select("ano, mes, payload, updated_at")
      .in("ano", [ano, prevY])
      .in("mes", [mes, prevM]);

    const targetRow = (mesRows ?? []).find((r) => r.ano === ano && r.mes === mes);
    const prevRow = (mesRows ?? []).find((r) => r.ano === prevY && r.mes === prevM);

    const now = Date.now();
    const targetStale = !targetRow || (now - new Date(targetRow.updated_at).getTime()) > MES_TTL_MS;
    const prevStale = !prevRow || (now - new Date(prevRow.updated_at).getTime()) > MES_TTL_MS;

    // se algum mês está faltando/velho → dispara background (nunca bloqueia)
    if (targetStale) triggerMonthCompute(ano, mes);
    if (prevStale) triggerMonthCompute(prevY, prevM);

    // servir do cache combinado se ainda não temos os 2 meses
    if (!targetRow || !prevRow) {
      const { data: combined } = await supa
        .from("k2cob_inadimplencia_titulos_cache")
        .select("payload, updated_at")
        .eq("ano", ano).eq("mes", mes).maybeSingle();
      if (combined) {
        return new Response(JSON.stringify({
          ...(combined.payload as Record<string, unknown>),
          _cache: { updated_at: combined.updated_at, stale: true, warming: true },
        }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({
        ano, mes, warming: true,
        projecao_titulos: 0, projecao_valor: 0,
        target: null, prev: null,
        range_target: rangeForMonth(ano, mes),
        range_prev: rangeForMonth(prevY, prevM),
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const target = (targetRow.payload as any).base;
    const prev = (prevRow.payload as any).base;
    const combinedPayload = {
      ano, mes,
      range_target: (targetRow.payload as any).range,
      range_prev: (prevRow.payload as any).range,
      target, prev,
      projecao_titulos: Math.max(0, target.titulos - prev.titulos),
      projecao_valor: Math.max(0, target.valor - prev.valor),
    };
    await supa.from("k2cob_inadimplencia_titulos_cache").upsert({
      ano, mes, payload: combinedPayload, updated_at: new Date().toISOString(),
    });
    return new Response(JSON.stringify({
      ...combinedPayload,
      _cache: { updated_at: new Date().toISOString(), stale: targetStale || prevStale },
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
