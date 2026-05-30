// Sync diário: popula k2cob_contratos_alvo com contratos do IXC em
// bloqueio automático (status_internet='CA') e em atraso (status_internet='FA').
// Enriquecimento: telefone do cliente + valor em aberto + dias de atraso.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const TIME_BUDGET_MS = 140_000;
const RP_CONTRATOS = 500;
const BATCH_ENRICH = 80;

async function ixcRequest(apiToken: string, endpoint: string, payload: Record<string, unknown>) {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(apiToken)}`,
    ixcsoft: "listar",
  };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) params.append(k, String(v));
  const res = await fetch(`${IXC_BASE_URL}/${endpoint}`, {
    method: "POST",
    headers,
    body: params.toString(),
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { throw new Error(`IXC ${endpoint} non-json: ${text.slice(0, 200)}`); }
  if (!res.ok) throw new Error(`IXC ${endpoint} HTTP ${res.status}`);
  if (json?.type === "error") throw new Error(`IXC ${endpoint}: ${json.message || "erro"}`);
  return json;
}

const onlyDigits = (v: unknown) => String(v ?? "").replace(/\D+/g, "") || null;
const cleanText = (v: unknown) => {
  const t = String(v ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return !t || t === "0" ? null : t;
};
const toDate = (v: unknown): string | null => {
  const t = cleanText(v);
  if (!t) return null;
  const d = t.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d.startsWith("0000")) return null;
  return d;
};
const toNum = (v: unknown): number => {
  if (v === null || v === undefined || v === "") return 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  let s = String(v).trim();
  if (s.includes(",") && s.includes(".")) s = s.replace(/\./g, "").replace(",", ".");
  else if (s.includes(",")) s = s.replace(",", ".");
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
};

async function fetchContratosByStatus(apiToken: string, statusInternet: "CA" | "FA") {
  const out: any[] = [];
  let page = 1;
  let total = Number.POSITIVE_INFINITY;
  let acc = 0;
  while (acc < total && page <= 200) {
    const grid = JSON.stringify([
      { TB: "cliente_contrato.status_internet", OP: "=", P: statusInternet },
    ]);
    const data = await ixcRequest(apiToken, "cliente_contrato", {
      qtype: "cliente_contrato.id",
      query: "",
      oper: "=",
      page: String(page),
      rp: String(RP_CONTRATOS),
      sortname: "cliente_contrato.id",
      sortorder: "asc",
      grid_param: grid,
    });
    const reg = Array.isArray(data?.registros) ? data.registros : [];
    if (page === 1) {
      const t = parseInt(String(data?.total ?? reg.length), 10);
      total = Number.isFinite(t) && t > 0 ? t : reg.length;
    }
    if (reg.length === 0) break;
    out.push(...reg);
    acc += reg.length;
    if (reg.length < RP_CONTRATOS) break;
    page += 1;
  }
  return out;
}

async function fetchClientesByIds(apiToken: string, ids: string[]): Promise<Record<string, any>> {
  const map: Record<string, any> = {};
  for (let i = 0; i < ids.length; i += BATCH_ENRICH) {
    const slice = ids.slice(i, i + BATCH_ENRICH);
    const grid = JSON.stringify([
      { TB: "cliente.id", OP: "in", P: slice.join(",") },
    ]);
    try {
      const data = await ixcRequest(apiToken, "cliente", {
        qtype: "cliente.id",
        query: "",
        oper: "=",
        page: "1",
        rp: String(slice.length),
        sortname: "cliente.id",
        sortorder: "asc",
        grid_param: grid,
      });
      const reg = Array.isArray(data?.registros) ? data.registros : [];
      for (const c of reg) {
        map[String(c.id)] = c;
      }
    } catch (e) {
      console.warn("[sync-alvo] cliente batch err", (e as Error).message);
    }
  }
  return map;
}

// Soma fn_areceber em aberto (status='A') POR CONTRATO (filtro "in" no grid não funciona consistentemente no IXC)
// Concorrência paralela para varrer milhares de contratos rápido.
const CONCURRENCY_OPEN = 24;
async function fetchAbertoByContratos(
  apiToken: string,
  contractIds: string[],
): Promise<Record<string, { valor: number; titulos: number; vencMin: string | null }>> {
  const map: Record<string, { valor: number; titulos: number; vencMin: string | null }> = {};
  let okCount = 0;
  let errCount = 0;
  for (let i = 0; i < contractIds.length; i += CONCURRENCY_OPEN) {
    const batch = contractIds.slice(i, i + CONCURRENCY_OPEN);
    await Promise.all(
      batch.map(async (cid) => {
        try {
          const grid = JSON.stringify([
            { TB: "fn_areceber.status", OP: "=", P: "A" },
          ]);
          const data = await ixcRequest(apiToken, "fn_areceber", {
            qtype: "fn_areceber.id_contrato",
            query: cid,
            oper: "=",
            page: "1",
            rp: "100",
            sortname: "fn_areceber.data_vencimento",
            sortorder: "asc",
            grid_param: grid,
          });
          const reg = Array.isArray(data?.registros) ? data.registros : [];
          if (i === 0 && cid === batch[0]) {
            console.log("[sync-alvo] sample fn_areceber keys:", reg[0] ? Object.keys(reg[0]).join(",") : "EMPTY");
          }
          if (!reg.length) { okCount++; return; }
          let valor = 0;
          let vencMin: string | null = null;
          for (const r of reg) {
            valor += toNum(r.valor) || toNum(r.valor_total);
            const venc = toDate(r.data_vencimento);
            if (venc && (!vencMin || venc < vencMin)) vencMin = venc;
          }
          map[cid] = { valor, titulos: reg.length, vencMin };
          okCount++;
        } catch (e) {
          errCount++;
          if (errCount < 5) console.warn("[sync-alvo] fn_areceber contrato err", cid, (e as Error).message);
        }
      }),
    );
  }
  console.log(`[sync-alvo] aberto: ok=${okCount} err=${errCount} comDivida=${Object.keys(map).length}`);
  return map;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const startedAt = Date.now();
  const apiToken = Deno.env.get("DEVLEM1_API_TOKEN");
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  if (!apiToken) {
    return new Response(JSON.stringify({ error: "DEVLEM1_API_TOKEN missing" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  const sb = createClient(supabaseUrl, serviceKey);

  const { data: runIns } = await sb.from("k2cob_sync_runs").insert({}).select("id").single();
  const runId = runIns?.id as string | undefined;

  try {
    // 1) Buscar contratos por status
    const [contratosCA, contratosFA] = await Promise.all([
      fetchContratosByStatus(apiToken, "CA"),
      fetchContratosByStatus(apiToken, "FA"),
    ]);
    const todos = [...contratosCA, ...contratosFA];
    console.log(`[sync-alvo] CA=${contratosCA.length} FA=${contratosFA.length}`);

    // dedup por id de contrato
    const byContractId = new Map<string, any>();
    for (const c of todos) {
      const id = String(c.id ?? "").trim();
      if (!id) continue;
      byContractId.set(id, c);
    }
    const contratos = Array.from(byContractId.values());

    const clienteIds = Array.from(
      new Set(contratos.map((c) => String(c.id_cliente ?? "").trim()).filter(Boolean)),
    );

    const contratoIds = contratos.map((c) => String(c.id ?? "").trim()).filter(Boolean);

    // 2) enriquecimento em paralelo
    const [clientesMap, abertoMap] = await Promise.all([
      fetchClientesByIds(apiToken, clienteIds),
      fetchAbertoByContratos(apiToken, contratoIds),
    ]);

    const hoje = new Date();
    const rows = contratos.map((c) => {
      const idContrato = String(c.id);
      const idCliente = String(c.id_cliente ?? "");
      const cli = clientesMap[idCliente] ?? {};
      const aberto = abertoMap[idContrato] ?? { valor: 0, titulos: 0, vencMin: null };
      const statusInternet = String(c.status_internet ?? "").toUpperCase();
      const statusLabel = statusInternet === "CA" ? "bloqueio_auto" : "em_atraso";
      const phone = onlyDigits(cli.telefone_celular) || onlyDigits(cli.whatsapp) || onlyDigits(cli.telefone_primario) || onlyDigits(cli.fone);
      const vencMin = aberto.vencMin;
      const dias = vencMin
        ? Math.max(0, Math.floor((hoje.getTime() - new Date(`${vencMin}T00:00:00`).getTime()) / 86_400_000))
        : null;
      return {
        ixc_contract_id: idContrato,
        ixc_client_id: idCliente,
        client_name: cleanText(cli.razao) ?? cleanText(cli.nome) ?? cleanText(cli.fantasia) ?? `Cliente #${idCliente}`,
        phone,
        city: cleanText(cli.cidade) ?? null,
        plano: cleanText(c.contrato) ?? cleanText(c.descricao) ?? null,
        plano_valor: toNum(c.valor_plano) || toNum(c.mensalidade) || null,
        status_internet: statusInternet,
        status_label: statusLabel,
        dias_atraso: dias,
        valor_em_aberto: aberto.valor || 0,
        titulos_em_aberto: aberto.titulos || 0,
        vencimento_mais_antigo: vencMin,
        data_ativacao: toDate(c.data_ativacao),
        raw: null,
        snapshot_em: new Date().toISOString(),
      };
    });

    // 3) Upsert em chunks
    let inseridos = 0;
    let atualizados = 0;
    const CHUNK = 500;
    for (let i = 0; i < rows.length; i += CHUNK) {
      const slice = rows.slice(i, i + CHUNK);
      const { error } = await sb
        .from("k2cob_contratos_alvo")
        .upsert(slice, { onConflict: "ixc_contract_id" });
      if (error) throw error;
      // sem distinguir insert/update aqui — somamos como "tocados"
      atualizados += slice.length;
    }

    // 4) Remover contratos que saíram do escopo (snapshot antigo)
    const cutoff = new Date(startedAt - 60_000).toISOString();
    const { count: removidos } = await sb
      .from("k2cob_contratos_alvo")
      .delete({ count: "exact" })
      .lt("snapshot_em", cutoff);

    if (runId) {
      await sb.from("k2cob_sync_runs").update({
        finalizado_em: new Date().toISOString(),
        ok: true,
        total_alvos: rows.length,
        inseridos,
        atualizados,
        removidos: removidos ?? 0,
        detalhes: { ca: contratosCA.length, fa: contratosFA.length, elapsed_ms: Date.now() - startedAt },
      }).eq("id", runId);
    }

    return new Response(JSON.stringify({
      ok: true,
      total: rows.length,
      ca: contratosCA.length,
      fa: contratosFA.length,
      removidos: removidos ?? 0,
      elapsed_ms: Date.now() - startedAt,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.error("[k2cob-sync-contratos-alvo] erro:", msg);
    if (runId) {
      await sb.from("k2cob_sync_runs").update({
        finalizado_em: new Date().toISOString(),
        ok: false,
        erro: msg,
      }).eq("id", runId);
    }
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
