// Ranking de performance dos instaladores em um período (date_from/date_to).
// Fonte da verdade: cliente_contrato.data_ativacao (mesmo critério usado no
// dashboard comercial para contar "instalações"). Para cada contrato ativado
// no período, buscamos a OS de instalação correspondente em su_oss_chamado
// para obter o técnico responsável + tempo de execução, e o plano/valor via
// vd_contrato/vd_contrato_itens/produtos.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const INSTALL_ASSUNTO_IDS = new Set(["7", "27", "32", "65", "83"]);

async function ixcRequest(
  apiToken: string,
  endpoint: string,
  payload: Record<string, unknown>,
): Promise<any> {
  const url = `${IXC_BASE_URL}/${endpoint}`;
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(apiToken)}`,
    ixcsoft: "listar",
  };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) {
    params.append(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  const res = await fetch(url, { method: "POST", headers, body: params.toString() });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch {
    throw new Error(`IXC ${endpoint} non-json (HTTP ${res.status}): ${text.slice(0, 200)}`);
  }
  if (!res.ok) throw new Error(`IXC ${endpoint} HTTP ${res.status}`);
  return json;
}

function parseMoney(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return value > 0 ? value : null;
  const raw = String(value).trim();
  const m = raw.match(/(?:R\$\s*)?(\d+(?:\.\d{3})*,\d{2}|\d+\.\d{2}|\d+)/i);
  if (!m) return null;
  const t = m[1];
  const norm = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  const n = Number(norm);
  return n > 0 ? n : null;
}
function normMonthly(v: number | null): number | null {
  if (!v || !Number.isFinite(v) || v <= 0) return null;
  const n = v >= 1000 ? v / 100 : v;
  return Number(n.toFixed(2));
}

function diffMinutes(a: string | null | undefined, b: string | null | undefined): number | null {
  if (!a || !b) return null;
  const da = new Date(String(a).replace(" ", "T"));
  const db = new Date(String(b).replace(" ", "T"));
  if (Number.isNaN(da.getTime()) || Number.isNaN(db.getTime())) return null;
  const diff = Math.round((db.getTime() - da.getTime()) / 60000);
  return diff > 0 && diff < 24 * 60 ? diff : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const { requireRole } = await import("../_shared/require-role.ts");
  const authCheck = await requireRole(req, ["admin", "supervisor", "comercial", "financeiro"]);
  if (!authCheck.ok) return authCheck.response;

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const API_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN");
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  try {
    if (!API_TOKEN) throw new Error("DEVLEM1_API_TOKEN não configurado");
    const body = await req.json().catch(() => ({}));
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    const date_from: string = body?.date_from ?? today;
    const date_to: string = body?.date_to ?? today;

    // 1) Contratos ativados no período
    const r = await ixcRequest(API_TOKEN, "cliente_contrato", {
      qtype: "cliente_contrato.data_ativacao",
      query: date_from,
      oper: "=",
      grid_param: JSON.stringify([
        { TB: "cliente_contrato.data_ativacao", OP: ">=", P: date_from },
        { TB: "cliente_contrato.data_ativacao", OP: "<=", P: date_to },
      ]),
      page: "1",
      rp: "5000",
      sortname: "cliente_contrato.data_ativacao",
      sortorder: "desc",
    });
    const contratos: any[] = Array.isArray(r?.registros) ? r.registros : [];

    const fetchOne = async (endpoint: string, idField: string, id: string) => {
      try {
        const r = await ixcRequest(API_TOKEN, endpoint, {
          qtype: idField, query: id, oper: "=", page: "1", rp: "1",
        });
        return r?.registros?.[0] ?? null;
      } catch { return null; }
    };

    const clientIds = [...new Set(contratos.map((c: any) => String(c.id_cliente ?? "").trim()).filter(Boolean))];
    const clientesMap: Record<string, any> = {};
    await Promise.all(clientIds.map(async (id) => {
      const c = await fetchOne("cliente", "cliente.id", id);
      if (c) clientesMap[String(c.id ?? id)] = c;
    }));

    // 2) Para cada contrato, busca a OS de instalação correspondente
    const pickTec = (o: any) =>
      o?.id_responsavel_tecnico ?? o?.id_responsavel ?? o?.id_funcionario ?? o?.id_tecnico ?? null;

    type OsInfo = { tecId: string | null; openedAt: string | null; closedAt: string | null };
    const osPorContrato: Record<string, OsInfo> = {};
    const tecIdsToFetch = new Set<string>();

    const CONC = 6;
    for (let i = 0; i < contratos.length; i += CONC) {
      const slice = contratos.slice(i, i + CONC);
      await Promise.all(slice.map(async (c: any) => {
        const cid = String(c.id_cliente ?? "").trim();
        const contratoId = String(c.id_contrato ?? c.id ?? "").trim();
        const activationDate = String(c.data_ativacao ?? "").slice(0, 10);
        if (!cid || !activationDate) return;
        try {
          const r = await ixcRequest(API_TOKEN, "su_oss_chamado", {
            qtype: "su_oss_chamado.id_cliente",
            query: cid,
            oper: "=",
            page: "1",
            rp: "100",
            sortname: "su_oss_chamado.id",
            sortorder: "desc",
          });
          const list: any[] = Array.isArray(r?.registros) ? r.registros : [];
          const installs = list.filter((o) =>
            INSTALL_ASSUNTO_IDS.has(String(o.id_assunto)) &&
            String(o.status ?? "").toUpperCase() !== "C"
          );
          // prefere finalizada na data, depois finalizada qualquer, depois primeira
          const dateMatch = (o: any) => {
            const ds = [o.data_fechamento, o.data_final, o.data_hora_final, o.data_agenda, o.data_abertura]
              .map((v) => String(v ?? "").slice(0, 10));
            return ds.some((d) => d === activationDate);
          };
          const chosen =
            installs.find((o) => String(o.status ?? "").toUpperCase() === "F" && dateMatch(o)) ??
            installs.find((o) => dateMatch(o)) ??
            installs.find((o) => String(o.status ?? "").toUpperCase() === "F") ??
            installs[0] ?? null;
          if (!chosen) return;
          const tid = pickTec(chosen);
          if (tid) tecIdsToFetch.add(String(tid));
          osPorContrato[contratoId || cid] = {
            tecId: tid ? String(tid) : null,
            openedAt: chosen.data_abertura ?? chosen.data_agenda ?? null,
            closedAt: chosen.data_fechamento ?? chosen.data_final ?? chosen.data_hora_final ?? null,
          };
        } catch { /* ignore */ }
      }));
    }

    const tecnicoMap: Record<string, string> = {};
    await Promise.all(Array.from(tecIdsToFetch).map(async (id) => {
      const f = await fetchOne("funcionarios", "funcionarios.id", id);
      if (f) tecnicoMap[String(f.id ?? id)] = f.funcionario ?? f.nome ?? "";
    }));

    // 3) Plano + valor via vd_contrato + vd_contrato_itens + produtos
    const vdIds = [...new Set(contratos.map((c: any) => String(c.id_vd_contrato ?? "").trim()).filter((v) => v && v !== "0"))];
    const vdItensByVendaId = new Map<string, any[]>();
    const produtosMap = new Map<string, { nome: string; valor: number | null }>();

    for (let i = 0; i < vdIds.length; i += CONC) {
      const batch = vdIds.slice(i, i + CONC);
      await Promise.all(batch.map(async (vdId) => {
        try {
          const ir = await ixcRequest(API_TOKEN, "vd_contrato_itens", {
            qtype: "vd_contrato_itens.id_vd_contrato",
            query: vdId, oper: "=", page: "1", rp: "20",
          });
          const itens = Array.isArray(ir?.registros) ? ir.registros : [];
          if (itens.length) vdItensByVendaId.set(vdId, itens);
        } catch { /* ignore */ }
      }));
    }

    const productIds = new Set<string>();
    for (const itens of vdItensByVendaId.values()) {
      for (const it of itens) {
        const pid = String(it.id_produto ?? it.produto ?? "").trim();
        if (pid && pid !== "0") productIds.add(pid);
      }
    }
    const pidArr = Array.from(productIds);
    for (let i = 0; i < pidArr.length; i += CONC) {
      const batch = pidArr.slice(i, i + CONC);
      await Promise.all(batch.map(async (pid) => {
        try {
          const pr = await ixcRequest(API_TOKEN, "produtos", {
            qtype: "produtos.id", query: pid, oper: "=", page: "1", rp: "1",
          });
          const p = pr?.registros?.[0];
          if (p) {
            produtosMap.set(String(p.id), {
              nome: p.descricao ?? p.nome ?? "Plano",
              valor: normMonthly(parseMoney(p.valor) ?? parseMoney(p.preco_venda) ?? parseMoney(p.preco)),
            });
          }
        } catch { /* ignore */ }
      }));
    }

    // 4) Monta lista por instalador
    type InstallRow = {
      contrato_id: string;
      client_id: string;
      client_name: string;
      data_ativacao: string;
      plan_name: string | null;
      plan_value: number | null;
      duration_min: number | null;
    };
    const byTec = new Map<string, { tecnico_id: string; tecnico_name: string; rows: InstallRow[] }>();

    for (const c of contratos) {
      const cid = String(c.id_cliente ?? "").trim();
      const contratoId = String(c.id_contrato ?? c.id ?? "").trim();
      const cli = clientesMap[cid] ?? {};
      const os = osPorContrato[contratoId] ?? osPorContrato[cid];
      const tecId = os?.tecId ?? "sem_tecnico";
      const tecName = tecId !== "sem_tecnico" ? (tecnicoMap[tecId] ?? `Técnico ${tecId}`) : "Sem técnico";

      const vdId = String(c.id_vd_contrato ?? "").trim();
      const itens = vdId ? vdItensByVendaId.get(vdId) ?? [] : [];
      const ranked = [...itens].sort((a, b) => {
        const va = normMonthly(parseMoney(a.valor_unitario) ?? parseMoney(a.valor)) ?? 0;
        const vb = normMonthly(parseMoney(b.valor_unitario) ?? parseMoney(b.valor)) ?? 0;
        return vb - va;
      });
      const main = ranked[0];
      const pid = main ? String(main.id_produto ?? main.produto ?? "").trim() : "";
      const prod = pid ? produtosMap.get(pid) : null;
      const plan_name = prod?.nome ?? c.plano_velocidade ?? null;
      const plan_value =
        normMonthly(parseMoney(main?.valor_unitario) ?? parseMoney(main?.valor)) ??
        prod?.valor ??
        null;

      const row: InstallRow = {
        contrato_id: contratoId,
        client_id: cid,
        client_name: cli.razao ?? cli.nome ?? cli.fantasia ?? `Cliente #${cid}`,
        data_ativacao: String(c.data_ativacao ?? "").slice(0, 10),
        plan_name,
        plan_value,
        duration_min: diffMinutes(os?.openedAt, os?.closedAt),
      };

      const entry = byTec.get(tecId) ?? { tecnico_id: tecId, tecnico_name: tecName, rows: [] };
      entry.rows.push(row);
      byTec.set(tecId, entry);
    }

    const dayCount = (() => {
      const a = new Date(date_from + "T00:00:00");
      const b = new Date(date_to + "T00:00:00");
      const d = Math.round((b.getTime() - a.getTime()) / 86400000) + 1;
      return Math.max(1, d);
    })();

    const ranking = Array.from(byTec.values()).map((g) => {
      const dates = new Set(g.rows.map((r) => r.data_ativacao).filter(Boolean));
      const durations = g.rows.map((r) => r.duration_min).filter((v): v is number => typeof v === "number");
      const total_value = g.rows.reduce((acc, r) => acc + (r.plan_value ?? 0), 0);
      return {
        tecnico_id: g.tecnico_id,
        tecnico_name: g.tecnico_name,
        total: g.rows.length,
        active_days: dates.size,
        avg_per_day: g.rows.length / Math.max(1, dates.size || dayCount),
        avg_duration_min: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null,
        total_plan_value: Number(total_value.toFixed(2)),
        clients: g.rows.sort((a, b) => (b.data_ativacao ?? "").localeCompare(a.data_ativacao ?? "")),
      };
    }).sort((a, b) => b.total - a.total);

    try {
      await admin.from("ixc_query_log").insert({
        action: "instaladores_ranking",
        ok: true,
        details: { date_from, date_to, contratos: contratos.length, ranking_size: ranking.length },
      });
    } catch { /* ignore */ }

    return new Response(JSON.stringify({ ok: true, date_from, date_to, ranking }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("instaladores-ranking error:", msg);
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
