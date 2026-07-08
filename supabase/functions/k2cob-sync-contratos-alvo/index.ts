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
    // Filtra também por status do contrato = 'A' (Ativo). O IXC dashboard
    // "Contratos por status" só conta contratos ATIVOS — contratos cancelados/
    // inativos/desativados podem ainda ter status_internet='CA' no IXC mas
    // não aparecem no widget, inflando nossa base em ~5 linhas.
    const grid = JSON.stringify([
      { TB: "cliente_contrato.status_internet", OP: "=", P: statusInternet },
      { TB: "cliente_contrato.status", OP: "=", P: "A" },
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
      console.log(`[sync-alvo] ${statusInternet} total=${total} (apenas status=A)`);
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
  // IXC retorna HTML de erro quando usamos grid_param/IN no endpoint `cliente`.
  // Padrão estável (mesmo que retencao-final-enrich): uma requisição por id,
  // com concorrência. Logamos uma amostra para conferir nomes de campos.
  const CONCURRENCY = 10;
  let sampled = false;
  let i = 0;
  async function worker() {
    while (i < ids.length) {
      const idx = i++;
      const id = ids[idx];
      try {
        const data = await ixcRequest(apiToken, "cliente", {
          qtype: "cliente.id",
          query: String(id),
          oper: "=",
          page: "1",
          rp: "1",
        });
        const reg = Array.isArray(data?.registros) ? data.registros[0] : null;
        if (reg) {
          map[String(reg.id ?? id)] = reg;
          if (!sampled) {
            sampled = true;
            const phoneLike = Object.keys(reg).filter((k) => /fone|telef|celular|whats|phone/i.test(k));
            console.log("[sync-alvo] cliente phone-like sample:", JSON.stringify(
              Object.fromEntries(phoneLike.map((k) => [k, reg[k]])),
            ));
          }
        }
      } catch (e) {
        console.warn("[sync-alvo] cliente id err", id, (e as Error).message.slice(0, 120));
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  console.log(`[sync-alvo] clientes resolvidos: ${Object.keys(map).length}/${ids.length}`);
  return map;
}

// Soma fn_areceber vencido/em aberto (status='A') varrendo o financeiro uma vez.
// O IXC tem falhado tanto com filtro IN quanto com milhares de chamadas por contrato;
// buscar por status/data e filtrar os contratos alvo localmente é mais estável.
const OPEN_RP = 5000;
const saoPauloToday = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

async function fetchAbertoByContratos(
  apiToken: string,
  contractIds: string[],
): Promise<Record<string, { valor: number; titulos: number; vencMin: string | null }>> {
  const map: Record<string, { valor: number; titulos: number; vencMin: string | null }> = {};
  const alvo = new Set(contractIds.map((id) => String(id).trim()).filter(Boolean));
  const today = saoPauloToday();
  const grid = JSON.stringify([
    { TB: "fn_areceber.status", OP: "=", P: "A" },
    { TB: "fn_areceber.data_vencimento", OP: "<=", P: today },
  ]);

  let page = 1;
  let total = Number.POSITIVE_INFINITY;
  let scanned = 0;
  while (scanned < total && page <= 100) {
    const data = await ixcRequest(apiToken, "fn_areceber", {
      qtype: "fn_areceber.id",
      query: "",
      oper: "=",
      page: String(page),
      rp: String(OPEN_RP),
      sortname: "fn_areceber.data_vencimento",
      sortorder: "asc",
      grid_param: grid,
    });
    const reg = Array.isArray(data?.registros) ? data.registros : [];
    if (page === 1) {
      const parsedTotal = parseInt(String(data?.total ?? reg.length), 10);
      total = Number.isFinite(parsedTotal) && parsedTotal > 0 ? parsedTotal : reg.length;
      console.log("[sync-alvo] sample fn_areceber keys:", reg[0] ? Object.keys(reg[0]).join(",") : "EMPTY");
    }
    if (!reg.length) break;

    for (const r of reg) {
      const cid = String(r.id_contrato ?? r.id_cliente_contrato ?? "").trim();
      if (!cid || !alvo.has(cid)) continue;
      const current = map[cid] ?? { valor: 0, titulos: 0, vencMin: null };
      current.valor += toNum(r.valor_aberto) || toNum(r.valor) || toNum(r.valor_total) || toNum(r.saldo);
      current.titulos += 1;
      const venc = toDate(r.data_vencimento);
      if (venc && (!current.vencMin || venc < current.vencMin)) current.vencMin = venc;
      map[cid] = current;
    }

    scanned += reg.length;
    if (reg.length < OPEN_RP) break;
    page += 1;
  }
  console.log(`[sync-alvo] aberto: scanned=${scanned} alvoComDivida=${Object.keys(map).length}`);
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
    // Pré-carrega telefones já conhecidos para pular fetch IXC (idempotência)
    const phoneByClient: Record<string, string> = {};
    {
      const CHUNK = 1000;
      for (let i = 0; i < clienteIds.length; i += CHUNK) {
        const slice = clienteIds.slice(i, i + CHUNK);
        const { data } = await sb
          .from("k2cob_contratos_alvo")
          .select("ixc_client_id,phone")
          .in("ixc_client_id", slice)
          .not("phone", "is", null);
        (data ?? []).forEach((r: any) => {
          const p = String(r.phone ?? "").replace(/\D+/g, "");
          if (p) phoneByClient[String(r.ixc_client_id)] = p;
        });
      }
    }
    const clientesPendentes = clienteIds.filter((id) => !phoneByClient[id]);
    console.log(`[sync-alvo] clientes já com phone: ${Object.keys(phoneByClient).length} / faltam: ${clientesPendentes.length}`);
    const [clientesMap, abertoMap, clientesLocais] = await Promise.all([
      fetchClientesByIds(apiToken, clientesPendentes),
      fetchAbertoByContratos(apiToken, contratoIds),
      // Fallback de nomes via tabela local clientes_ixc (sempre atualizada)
      (async () => {
        const out: Record<string, string> = {};
        const CHUNK = 1000;
        const numIds = clienteIds.map((s) => Number(s)).filter((n) => Number.isFinite(n));
        for (let i = 0; i < numIds.length; i += CHUNK) {
          const slice = numIds.slice(i, i + CHUNK);
          const { data } = await sb
            .from("clientes_ixc")
            .select("id_cliente,nome")
            .in("id_cliente", slice);
          (data ?? []).forEach((r: any) => {
            if (r?.nome) out[String(r.id_cliente)] = String(r.nome);
          });
        }
        return out;
      })(),
    ]);

    const hoje = new Date();
    const rows = contratos.map((c) => {
      const idContrato = String(c.id);
      const idCliente = String(c.id_cliente ?? "");
      const cli = clientesMap[idCliente] ?? {};
      const aberto = abertoMap[idContrato] ?? { valor: 0, titulos: 0, vencMin: null };
      const statusInternet = String(c.status_internet ?? "").toUpperCase();
      const statusLabel = statusInternet === "CA" ? "bloqueio_auto" : "em_atraso";
      const phone = onlyDigits(cli.telefone_celular) || onlyDigits(cli.whatsapp) || onlyDigits(cli.telefone_primario) || onlyDigits(cli.fone) || phoneByClient[idCliente] || null;
      const vencMin = aberto.vencMin;
      // Modelo "usa e paga": no bloqueio automático, no dia do vencimento já há 30 dias
      // de consumo a receber. Somamos 30 ao gap só para esse grupo.
      // Para "em atraso" (ainda não bloqueado) mantemos o gap puro (hoje - vencimento).
      const gapDias = vencMin
        ? Math.max(0, Math.floor((hoje.getTime() - new Date(`${vencMin}T00:00:00`).getTime()) / 86_400_000))
        : null;
      const dias = gapDias == null ? null : (statusLabel === "bloqueio_auto" ? gapDias + 30 : gapDias);
      return {
        ixc_contract_id: idContrato,
        ixc_client_id: idCliente,
        client_name: cleanText(cli.razao) ?? cleanText(cli.nome) ?? cleanText(cli.fantasia) ?? cleanText(clientesLocais[idCliente]) ?? null,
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

    // 4b) Filtro defensivo: remove "fantasmas" — IXC ainda reporta CA/FA mas
    // não há título em aberto (valor=0 e sem vencimento). Provavelmente já
    // pagaram e o IXC não atualizou o status_internet. Sem título, não há o
    // que cobrar e não devem inflar a carteira nem entrar na fila de disparo.
    const { count: fantasmas } = await sb
      .from("k2cob_contratos_alvo")
      .delete({ count: "exact" })
      .or("valor_em_aberto.eq.0,valor_em_aberto.is.null")
      .is("vencimento_mais_antigo", null);
    console.log(`[sync-alvo] fantasmas removidos (sem título aberto): ${fantasmas ?? 0}`);

    if (runId) {
      await sb.from("k2cob_sync_runs").update({
        finalizado_em: new Date().toISOString(),
        ok: true,
        total_alvos: rows.length,
        inseridos,
        atualizados,
        removidos: removidos ?? 0,
        detalhes: { ca: contratosCA.length, fa: contratosFA.length, fantasmas: fantasmas ?? 0, elapsed_ms: Date.now() - startedAt },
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
