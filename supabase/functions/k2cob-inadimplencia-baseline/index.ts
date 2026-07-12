// Baseline de inadimplência K2Cob — safra do último mês fechado.
//
// Ações:
//   ?action=probe                        → devolve 1 registro cru do IXC (debug de campos)
//   ?action=build&ano=&mes=              → constrói baseline do mês (idempotente, upsert)
//   ?action=refresh&ano=&mes=            → reconsulta IDs no IXC e atualiza data_pagamento
//   GET default ?ano=&mes=               → devolve stats do baseline + curva diária
//
// Regra do "estava inadimplente no fechamento de <mes>":
//   fn_areceber.data_vencimento BETWEEN <ini> AND <fim> (com rollover fim-de-semana)
//   AND (data_pagamento IS NULL OR data_pagamento > <fim>)
//   AND cliente_contrato.status = 'A'

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const TOKEN = Deno.env.get("DEVLEM1_API_TOKEN")!;
const SUPA_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const isWeekend = (d: Date) => { const w = d.getDay(); return w === 0 || w === 6; };
function rollForward(d: Date) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  while (isWeekend(x)) x.setDate(x.getDate() + 1);
  return x;
}
function rangeForMonth(y: number, m: number) {
  const end = rollForward(new Date(y, m, 0));
  const prevY = m === 1 ? y - 1 : y;
  const prevM = m === 1 ? 12 : m - 1;
  const prevEnd = rollForward(new Date(prevY, prevM, 0));
  const start = new Date(prevEnd); start.setDate(start.getDate() + 1);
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
  if (!r.ok) throw new Error(`IXC ${endpoint} ${r.status}: ${t.slice(0, 300)}`);
  return JSON.parse(t);
}

const yieldLoop = () => new Promise<void>((r) => setTimeout(r, 0));

// Extrai a data de pagamento de um registro fn_areceber, cobrindo variações do IXC.
function extractDataPagamento(t: any): string | null {
  // IXC usa `pagamento_data` (preferencial) e `baixa_data` como fallback.
  const candidates = ["pagamento_data", "baixa_data", "credito_data"];
  for (const k of candidates) {
    const v = t?.[k];
    if (v && typeof v === "string" && v.length >= 10 && v !== "0000-00-00" && v !== "0000-00-00 00:00:00") {
      return v.slice(0, 10);
    }
  }
  return null;
}
function contratoEfetivo(t: any): string {
  const c = String(t.id_contrato ?? "");
  if (c && c !== "0") return c;
  const a = String(t.id_contrato_avulso ?? "");
  if (a && a !== "0") return a;
  return "";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const url = new URL(req.url);
    const action = url.searchParams.get("action") ?? "stats";
    const supa = createClient(SUPA_URL, SERVICE);
    const json = (obj: unknown, status = 200) =>
      new Response(JSON.stringify(obj), {
        status,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });

    // ---------- PROBE ----------
    if (action === "probe") {
      const j = await ixcListar("/fn_areceber", {
        qtype: "fn_areceber.id", query: "", session: "1",
        sortname: "fn_areceber.id", sortorder: "desc",
        rp: "1", page: "1",
      });
      const first = j?.registros?.[0] ?? null;
      return json({
        campos: first ? Object.keys(first).sort() : [],
        exemplo: first,
      });
    }

    const nowSp = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date());
    const [ySp, mSp] = nowSp.split("-").map(Number);
    // último mês fechado default
    const defPrevY = mSp === 1 ? ySp - 1 : ySp;
    const defPrevM = mSp === 1 ? 12 : mSp - 1;
    const ano = parseInt(url.searchParams.get("ano") ?? String(defPrevY), 10);
    const mes = parseInt(url.searchParams.get("mes") ?? String(defPrevM), 10);
    const range = rangeForMonth(ano, mes);

    // ---------- BUILD ----------
    if (action === "build") {
      // Busca TODOS os títulos com vencimento no mês (sem filtro de status)
      // Estratégia leve: 2 queries com filtro server-side (evita puxar toda base).
      //   A) status='A' hoje → títulos ainda inadimplentes.
      //   B) pagamento_data > fim_mes → títulos que foram pagos APÓS o fechamento
      //      (estavam inadimplentes na foto de fechamento).
      const fetchAllPages = async (grid_param: string) => {
        const rp = 500;
        const acc: any[] = [];
        let page = 1, total = Number.POSITIVE_INFINITY, pages = 0;
        while (acc.length < total && pages < 200) {
          const j = await ixcListar("/fn_areceber", {
            qtype: "fn_areceber.id", query: "", session: "1",
            sortname: "fn_areceber.id", sortorder: "asc",
            rp: String(rp), page: String(page), grid_param,
          });
          const regs: any[] = j?.registros ?? [];
          if (pages === 0) {
            const t = parseInt(String(j?.total ?? regs.length), 10);
            total = Number.isFinite(t) && t > 0 ? t : regs.length;
          }
          if (regs.length === 0) break;
          for (const t of regs) acc.push(t);
          pages++;
          await yieldLoop();
          if (regs.length < rp) break;
          page++;
        }
        return acc;
      };

      const gpA = JSON.stringify([
        { TB: "fn_areceber.data_vencimento", OP: ">=", P: range.from },
        { TB: "fn_areceber.data_vencimento", OP: "<=", P: range.to },
        { TB: "fn_areceber.status", OP: "=", P: "A" },
      ]);
      const gpB = JSON.stringify([
        { TB: "fn_areceber.data_vencimento", OP: ">=", P: range.from },
        { TB: "fn_areceber.data_vencimento", OP: "<=", P: range.to },
        { TB: "fn_areceber.pagamento_data", OP: ">", P: range.to },
      ]);
      const tituliA = await fetchAllPages(gpA);
      const tituliB = await fetchAllPages(gpB);

      // Deduplica por id
      const byId = new Map<string, any>();
      for (const t of [...tituliA, ...tituliB]) byId.set(String(t.id), t);
      const candidatos = Array.from(byId.values());
      const titulos = candidatos; // p/ retorno de debug
      const fimMes = range.to;


      // Verifica contrato ativo
      const contratoIds = Array.from(new Set(candidatos.map(contratoEfetivo).filter(Boolean)));
      const contratoStatus = new Map<string, string>();
      const CHUNK = 100;
      for (let i = 0; i < contratoIds.length; i += CHUNK) {
        const chunk = contratoIds.slice(i, i + CHUNK);
        const gp = JSON.stringify([{ TB: "cliente_contrato.id", OP: "IN", P: chunk.join(",") }]);
        const j = await ixcListar("/cliente_contrato", {
          qtype: "cliente_contrato.id", query: "", session: "1",
          sortname: "cliente_contrato.id", sortorder: "asc",
          rp: "500", page: "1", grid_param: gp,
        });
        for (const c of (j?.registros ?? [])) {
          contratoStatus.set(String(c.id), String(c.status ?? "?"));
        }
        await yieldLoop();
      }

      // Monta linhas do baseline
      const rows = candidatos
        .filter((t) => contratoStatus.get(contratoEfetivo(t)) === "A")
        .map((t) => {
          const dp = extractDataPagamento(t);
          return {
            ano, mes,
            id_titulo: String(t.id),
            id_cliente: t.id_cliente ? String(t.id_cliente) : null,
            valor: parseFloat(String(t.valor ?? "0").replace(",", ".")) || 0,
            data_vencimento: t.data_vencimento ? String(t.data_vencimento).slice(0, 10) : null,
            data_pagamento: dp, // pode já estar preenchido se pago APÓS o fechamento
            contrato_status: "A",
            updated_at: new Date().toISOString(),
          };
        });

      // Upsert em lotes
      const BATCH = 500;
      for (let i = 0; i < rows.length; i += BATCH) {
        const slice = rows.slice(i, i + BATCH);
        const { error } = await supa.from("k2cob_inadimplencia_baseline")
          .upsert(slice, { onConflict: "ano,mes,id_titulo" });
        if (error) throw error;
      }

      return json({
        ok: true, ano, mes, range,
        titulos_bruto: titulos.length,
        candidatos: candidatos.length,
        baseline_gravado: rows.length,
        ja_pagos_apos_fechamento: rows.filter((r) => r.data_pagamento).length,
      });
    }

    // ---------- REFRESH ----------
    if (action === "refresh") {
      const { data: baseline, error } = await supa
        .from("k2cob_inadimplencia_baseline")
        .select("id_titulo, data_pagamento")
        .eq("ano", ano).eq("mes", mes);
      if (error) throw error;
      const ids = (baseline ?? []).map((r) => r.id_titulo);
      if (ids.length === 0) return json({ ok: true, refreshed: 0, novos_pagos: 0 });

      const paidNow = new Map<string, string | null>();
      const CHUNK = 200;
      for (let i = 0; i < ids.length; i += CHUNK) {
        const chunk = ids.slice(i, i + CHUNK);
        const gp = JSON.stringify([{ TB: "fn_areceber.id", OP: "IN", P: chunk.join(",") }]);
        const j = await ixcListar("/fn_areceber", {
          qtype: "fn_areceber.id", query: "", session: "1",
          sortname: "fn_areceber.id", sortorder: "asc",
          rp: "500", page: "1", grid_param: gp,
        });
        for (const t of (j?.registros ?? [])) {
          paidNow.set(String(t.id), extractDataPagamento(t));
        }
        await yieldLoop();
      }

      let novos = 0;
      const updates: { id_titulo: string; data_pagamento: string | null }[] = [];
      for (const r of baseline ?? []) {
        const antes = r.data_pagamento;
        const agora = paidNow.get(r.id_titulo) ?? null;
        if (agora !== antes) {
          if (!antes && agora) novos++;
          updates.push({ id_titulo: r.id_titulo, data_pagamento: agora });
        }
      }
      // Aplica updates
      for (const u of updates) {
        await supa.from("k2cob_inadimplencia_baseline")
          .update({ data_pagamento: u.data_pagamento, updated_at: new Date().toISOString() })
          .eq("ano", ano).eq("mes", mes).eq("id_titulo", u.id_titulo);
      }

      return json({ ok: true, ano, mes, baseline_size: ids.length, atualizados: updates.length, novos_pagos: novos });
    }

    // ---------- STATS (default) ----------
    // Pagina para escapar do limite default do PostgREST (1000 linhas).
    const rows: { valor: number | string | null; data_pagamento: string | null }[] = [];
    const PAGE = 1000;
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supa
        .from("k2cob_inadimplencia_baseline")
        .select("valor, data_pagamento")
        .eq("ano", ano).eq("mes", mes)
        .range(from, from + PAGE - 1);
      if (error) throw error;
      const batch = data ?? [];
      rows.push(...batch);
      if (batch.length < PAGE) break;
    }

    const baseline_titulos = rows?.length ?? 0;
    const baseline_valor = (rows ?? []).reduce((s, r) => s + Number(r.valor ?? 0), 0);
    const pagos = (rows ?? []).filter((r) => r.data_pagamento);
    const retidos_titulos = pagos.length;
    const retidos_valor = pagos.reduce((s, r) => s + Number(r.valor ?? 0), 0);
    const restante_titulos = baseline_titulos - retidos_titulos;
    const restante_valor = baseline_valor - retidos_valor;

    // Curva diária: cumulativo de pagamentos por dia
    const curva: Record<string, { pagos: number; valor: number }> = {};
    for (const r of pagos) {
      const d = r.data_pagamento!;
      curva[d] = curva[d] ?? { pagos: 0, valor: 0 };
      curva[d].pagos++;
      curva[d].valor += Number(r.valor ?? 0);
    }
    const curva_diaria = Object.entries(curva)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([data, v]) => ({ data, ...v }));

    return json({
      ano, mes, range,
      baseline_titulos, baseline_valor,
      retidos_titulos, retidos_valor,
      restante_titulos, restante_valor,
      curva_diaria,
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
