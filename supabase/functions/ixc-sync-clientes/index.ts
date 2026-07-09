// Sync de clientes do IXC para a tabela public.clientes_ixc.
// Estratégia: pagina radusuarios → enriquece com cliente_contrato + cliente.
//
// MODOS DE USO
// ------------
// 1) Sync completo automático (sem parâmetros):
//      curl -X POST "$SUPABASE_URL/functions/v1/ixc-sync-clientes" \
//        -H "Authorization: Bearer $ANON" -H "apikey: $ANON" \
//        -H "Content-Type: application/json" -d '{}'
//    A função descobre quantas páginas existem (rp=100) e roda em loop interno
//    até terminar OU até se aproximar do limite de tempo (~140s). Se não
//    couber tudo em uma chamada, retorna `incompleto: true` com
//    `ultima_pagina_processada`. Basta chamar de novo com
//    { "pagina_inicial": <ultima+1> } para continuar.
//
// 2) Sync por intervalo (manual):
//      curl ... -d '{"pagina_inicial":1,"pagina_final":3,"rp":100}'
//    Processa só esse intervalo.
//
// 3) Compat: também aceita { "max_paginas": N, "pagina_inicial": X, "rp": R }
//    (modo legado equivalente a intervalo X..X+N-1).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const TIME_BUDGET_MS = 140_000; // deixar margem antes do idle timeout (150s) do gateway

async function ixcRequest(apiToken: string, endpoint: string, payload: Record<string, unknown>) {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(apiToken)}`,
    ixcsoft: "listar",
  };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) params.append(k, String(v));
  const res = await fetch(`${IXC_BASE_URL}/${endpoint}`, { method: "POST", headers, body: params.toString() });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { throw new Error(`IXC ${endpoint} non-json: ${text.slice(0, 200)}`); }
  if (!res.ok) throw new Error(`IXC ${endpoint} HTTP ${res.status}: ${JSON.stringify(json).slice(0, 200)}`);
  return json;
}

const cleanText = (v: unknown) => {
  const t = String(v ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return !t || t === "0" ? null : t;
};
const toDate = (v: unknown): string | null => {
  const t = cleanText(v);
  if (!t) return null;
  const d = t.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  if (d.startsWith("0000") || d === "0000-00-00") return null;
  const [y, m, day] = d.split("-").map(Number);
  if (!y || !m || !day) return null;
  return d;
};
const extractNap = (login: string | null): string | null => {
  if (!login) return null;
  // CA: dígitos puros minúsculos -> mantém só dígitos (ex.: "ca_117@x" -> "117")
  // ARG/DG (ou outros prefixos alfa): preserva prefixo em MAIÚSCULAS e sufixo
  // (ex.: "arg_071@x" -> "ARG_071", "dg_350@x" -> "DG_350"), espelhando o
  // formato do KMZ. Captura tudo entre o início do login e o "@".
  const m = login.match(/^([a-zA-Z]+)_([a-zA-Z0-9]+)@/i);
  if (!m) return null;
  const tipo = m[1].toUpperCase();
  const sufixo = m[2];
  if (tipo === "CA") return sufixo.toLowerCase();
  return `${tipo}_${sufixo}`;
};


type Rad = { login: string | null; id_cliente: string | null; id_contrato: string | null };

/**
 * Processa UMA página de radusuarios: busca radusuarios → enriquece (cliente_contrato, cliente, cidade)
 * → faz upsert em clientes_ixc. Retorna métricas da página.
 */
async function processarPagina(opts: {
  apiToken: string;
  admin: ReturnType<typeof createClient>;
  page: number;
  rp: number;
  concurrency: number;
  since?: string | null; // ISO datetime para filtro incremental por data_alteracao
}): Promise<{ rad_count: number; clientes_distintos: number; upserts: number; total_api: number }> {
  const { apiToken, admin, page, rp, concurrency, since } = opts;

  // 1) radusuarios desta página (full ou incremental por data_alteracao)
  const radPayload: Record<string, unknown> = since
    ? {
        qtype: "radusuarios.data_alteracao",
        query: since.replace("T", " ").slice(0, 19), // "YYYY-MM-DD HH:MM:SS"
        oper: ">",
        page: String(page),
        rp: String(rp),
        sortname: "radusuarios.data_alteracao",
        sortorder: "asc",
      }
    : {
        qtype: "radusuarios.id",
        query: "",
        oper: ">",
        page: String(page),
        rp: String(rp),
        sortname: "radusuarios.id",
        sortorder: "asc",
      };
  const r = await ixcRequest(apiToken, "radusuarios", radPayload);
  const regs: any[] = Array.isArray(r?.registros) ? r.registros : [];
  const totalApi = Number(r?.total ?? 0);

  const rads: Rad[] = regs.map((reg) => ({
    login: cleanText(reg.login ?? reg.usuario),
    id_cliente: cleanText(reg.id_cliente),
    id_contrato: cleanText(reg.id_contrato),
  }));

  // 2) Granularidade = 1 linha por CONTRATO. Sem dedupar por id_cliente:
  //    clientes com múltiplos contratos/logins agora são todos refletidos.
  //    Rads sem id_contrato (raros) buscam contratos do cliente como fallback.
  type EnrichedRad = { login: string | null; id_cliente: string; id_contrato: string };
  const enriched: EnrichedRad[] = [];
  const radsSemContrato: Rad[] = [];
  for (const rad of rads) {
    if (!rad.id_cliente) continue;
    if (rad.id_contrato) enriched.push({ login: rad.login, id_cliente: rad.id_cliente, id_contrato: rad.id_contrato });
    else radsSemContrato.push(rad);
  }

  for (let i = 0; i < radsSemContrato.length; i += concurrency) {
    const batch = radsSemContrato.slice(i, i + concurrency);
    await Promise.all(batch.map(async (rad) => {
      try {
        const r3 = await ixcRequest(apiToken, "cliente_contrato", {
          qtype: "cliente_contrato.id_cliente", query: rad.id_cliente!, oper: "=",
          page: "1", rp: "50",
          sortname: "cliente_contrato.id", sortorder: "desc",
        });
        const list: any[] = r3?.registros ?? [];
        for (const reg of list) {
          const idc = cleanText(reg.id);
          if (!idc) continue;
          enriched.push({ login: rad.login, id_cliente: rad.id_cliente!, id_contrato: idc });
        }
      } catch (e) { console.warn("contratos do cliente fail", rad.id_cliente, String(e).slice(0, 120)); }
    }));
  }

  if (enriched.length === 0) {
    return { rad_count: rads.length, clientes_distintos: 0, upserts: 0, total_api: totalApi };
  }

  const clienteIds = [...new Set(enriched.map((r) => r.id_cliente))];
  const contratoIds = [...new Set(enriched.map((r) => r.id_contrato))];

  // 3) cliente_contrato: 1 lookup por contrato
  const contratoInfo = new Map<string, { status_internet: string | null; data_ativacao: string | null; data_cancelamento: string | null }>();
  for (let i = 0; i < contratoIds.length; i += concurrency) {
    const batch = contratoIds.slice(i, i + concurrency);
    await Promise.all(batch.map(async (idc) => {
      try {
        const r2 = await ixcRequest(apiToken, "cliente_contrato", {
          qtype: "cliente_contrato.id", query: idc, oper: "=", page: "1", rp: "1",
        });
        const reg = (r2?.registros ?? [])[0];
        if (reg) contratoInfo.set(idc, {
          status_internet: cleanText(reg.status_internet),
          data_ativacao: toDate(reg.data_ativacao ?? reg.data_inicio ?? reg.data_inclusao),
          data_cancelamento: toDate(reg.data_cancelamento ?? reg.data_desativacao ?? reg.data_baixa),
        });
      } catch (e) { console.warn("contrato fail", idc, String(e).slice(0, 120)); }
    }));
  }

  // 4) cliente (1 lookup por cliente distinto)
  const clienteInfo = new Map<string, { nome: string | null; endereco: string | null; logradouro: string | null; numero: string | null; bairro: string | null; cidade_id: string | null; status_cliente: string | null; cnpj_cpf: string | null }>();
  for (let i = 0; i < clienteIds.length; i += concurrency) {
    const batch = clienteIds.slice(i, i + concurrency);
    await Promise.all(batch.map(async (cid) => {
      try {
        const r2 = await ixcRequest(apiToken, "cliente", { qtype: "cliente.id", query: cid, oper: "=", page: "1", rp: "1" });
        const reg = (r2?.registros ?? [])[0];
        if (reg) clienteInfo.set(cid, {
          nome: cleanText(reg.razao ?? reg.fantasia ?? reg.nome),
          endereco: cleanText(reg.endereco),
          logradouro: cleanText(reg.endereco),
          numero: cleanText(reg.numero),
          bairro: cleanText(reg.bairro),
          cidade_id: cleanText(reg.cidade ?? reg.id_cidade),
          status_cliente: cleanText(reg.ativo ?? reg.status),
          cnpj_cpf: (cleanText(reg.cnpj_cpf ?? reg.cpf ?? reg.cnpj) ?? "").replace(/\D+/g, "") || null,
        });
      } catch (e) { console.warn("cliente fail", cid, String(e).slice(0, 120)); }
    }));
  }

  // 5) cidades
  const cidadeIds = [...new Set([...clienteInfo.values()].map(c => c.cidade_id).filter(Boolean) as string[])];
  const cidadeMap = new Map<string, string>();
  for (let i = 0; i < cidadeIds.length; i += concurrency) {
    const batch = cidadeIds.slice(i, i + concurrency);
    await Promise.all(batch.map(async (id) => {
      try {
        const r2 = await ixcRequest(apiToken, "cidade", { qtype: "cidade.id", query: id, oper: "=", page: "1", rp: "1" });
        const reg = (r2?.registros ?? [])[0];
        if (reg) cidadeMap.set(id, cleanText(reg.nome ?? reg.cidade) ?? "");
      } catch { /* ignore */ }
    }));
  }

  // 6) upsert: 1 linha por contrato (PK = id_contrato)
  const rows = enriched.map((rad) => {
    const c = clienteInfo.get(rad.id_cliente);
    const ct = contratoInfo.get(rad.id_contrato);
    const cidade = c?.cidade_id ? cidadeMap.get(c.cidade_id) ?? null : null;
    const enderecoFull = [
      c?.logradouro,
      c?.numero ? `, ${c.numero}` : "",
      c?.bairro ? ` — ${c.bairro}` : "",
      cidade ? `, ${cidade}` : "",
    ].filter(Boolean).join("");
    return {
      id_cliente: Number(rad.id_cliente),
      nome: c?.nome ?? null,
      endereco: enderecoFull || null,
      logradouro: c?.logradouro ?? null,
      numero: c?.numero ?? null,
      bairro: c?.bairro ?? null,
      cidade: cidade,
      id_contrato: Number(rad.id_contrato),
      login_pppoe: rad.login,
      prefixo_nap: extractNap(rad.login),
      status_internet: ct?.status_internet ?? null,
      status_cliente: c?.status_cliente ?? null,
      cnpj_cpf: c?.cnpj_cpf ?? null,
      data_ativacao: ct?.data_ativacao ?? null,
      data_cancelamento: ct?.data_cancelamento ?? null,
      sync_em: new Date().toISOString(),
    };
  });

  // Dedup por id_contrato (mantém último) — evita "ON CONFLICT cannot affect row a second time"
  const dedup = new Map<number, typeof rows[number]>();
  for (const r of rows) dedup.set(r.id_contrato, r);
  const uniqueRows = [...dedup.values()];

  let upserts = 0;
  const CHUNK = 500;
  for (let i = 0; i < uniqueRows.length; i += CHUNK) {
    const slice = uniqueRows.slice(i, i + CHUNK);
    const { error } = await admin.from("clientes_ixc").upsert(slice, { onConflict: "id_contrato" });
    if (error) throw new Error(`upsert chunk ${i}: ${error.message}`);
    upserts += slice.length;
  }

  return { rad_count: rads.length, clientes_distintos: clienteIds.length, upserts, total_api: totalApi };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const t0 = Date.now();
  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const API_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN");
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  try {
    if (!API_TOKEN) throw new Error("DEVLEM1_API_TOKEN não configurado");

    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const rp = Math.max(50, Math.min(Number(body.rp ?? 100), 1000));
    const CONCURRENCY = 8;

    // Modo: 'full' (todas as páginas), 'incremental' (filtra por data_alteracao > ultimo_sync_incremental),
    // ou 'intervalo' (legado: pagina_inicial+pagina_final/max_paginas).
    const hasInicial = body.pagina_inicial !== undefined && body.pagina_inicial !== null;
    const hasFinal = body.pagina_final !== undefined && body.pagina_final !== null;
    const hasMax = body.max_paginas !== undefined && body.max_paginas !== null;
    const modoIn: string = String(body.modo ?? "").toLowerCase();
    let modo: "intervalo" | "auto_full_sync" | "incremental";
    if (modoIn === "incremental") modo = "incremental";
    else if (modoIn === "full") modo = "auto_full_sync";
    else if (hasInicial && (hasFinal || hasMax)) modo = "intervalo";
    else modo = "auto_full_sync";

    // Carrega timestamp para modo incremental
    let since: string | null = null;
    let resumePage: number | null = null;
    if (modo === "incremental") {
      const { data: ctrl } = await admin
        .from("sync_control")
        .select("ultimo_sync_incremental")
        .eq("id", "ixc-clientes")
        .maybeSingle();
      since = (ctrl as any)?.ultimo_sync_incremental ?? null;
      if (!since) {
        // Sem marco anterior: usar janela de 24h como fallback
        since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
      }
    } else if (modo === "auto_full_sync" && !hasInicial) {
      // Retoma da próxima página salva entre execuções (cron)
      const { data: ctrl } = await admin
        .from("sync_control")
        .select("proxima_pagina_full")
        .eq("id", "ixc-clientes")
        .maybeSingle();
      const pp = Number((ctrl as any)?.proxima_pagina_full ?? 1);
      resumePage = Number.isFinite(pp) && pp >= 1 ? pp : 1;
    }

    let paginaInicial = Math.max(1, Math.min(Number(body.pagina_inicial ?? resumePage ?? 1), 10000));
    let paginaFinal: number | null = null;
    if (modo === "intervalo") {
      if (hasFinal) paginaFinal = Math.max(paginaInicial, Math.min(Number(body.pagina_final), 10000));
      else paginaFinal = paginaInicial + Math.max(1, Math.min(Number(body.max_paginas), 200)) - 1;
    }

    // Marca início do sync (para gravar como novo "since" no final, evita perder alterações ocorridas durante o sync)
    const runStartedAt = new Date().toISOString();

    console.log(`[ixc-sync-clientes] INICIO modo=${modo} rp=${rp} pagina_inicial=${paginaInicial} pagina_final=${paginaFinal ?? "auto"} since=${since ?? "-"}`);

    let totalRad = 0;
    let totalClientes = 0;
    let upserts = 0;
    let totalApi = 0;
    let ultimaPagina = paginaInicial - 1;
    let incompleto = false;
    let totalPaginas: number | null = null;

    let page = paginaInicial;
    while (true) {
      // Critério de parada por modo
      if (modo === "intervalo" && paginaFinal !== null && page > paginaFinal) break;

      // Time budget: se faltam menos de 25s, paramos e marcamos incompleto
      const elapsed = Date.now() - t0;
      if (elapsed > TIME_BUDGET_MS - 25_000) {
        if (modo === "auto_full_sync" || modo === "incremental") incompleto = true;
        console.log(`[ixc-sync-clientes] time-budget: parando antes da página ${page} (elapsed=${elapsed}ms)`);
        break;
      }

      const res = await processarPagina({ apiToken: API_TOKEN, admin, page, rp, concurrency: CONCURRENCY, since });
      totalRad += res.rad_count;
      totalClientes += res.clientes_distintos;
      upserts += res.upserts;
      totalApi = res.total_api || totalApi;
      ultimaPagina = page;
      if (totalApi > 0) totalPaginas = Math.ceil(totalApi / rp);

      console.log(`[ixc-sync-clientes] page=${page} rad=${res.rad_count} clientes=${res.clientes_distintos} upserts=${res.upserts} total_api=${totalApi}`);

      // Fim natural: API devolveu menos que rp → última página
      if (res.rad_count < rp) break;

      // Respeita totalPaginas se conhecido (vale para auto_full_sync e incremental)
      if (modo !== "intervalo" && totalPaginas !== null && page >= totalPaginas) break;

      page++;
      await new Promise((r) => setTimeout(r, 200));
    }

    // Atualiza sync_control quando completou (apenas para full/incremental e não incompleto)
    if (modo === "auto_full_sync" || modo === "incremental") {
      const patch: Record<string, unknown> = {
        atualizado_em: new Date().toISOString(),
      };
      if (!incompleto) {
        patch.ultimo_sync_incremental = runStartedAt;
        patch.total_registros_ultimo_sync = upserts;
        if (modo === "auto_full_sync") {
          patch.ultimo_sync_full = runStartedAt;
          patch.proxima_pagina_full = 1; // ciclo concluído → reinicia
        }
      } else if (modo === "auto_full_sync") {
        patch.proxima_pagina_full = ultimaPagina + 1; // retomada na próxima execução
      }
      await admin.from("sync_control").update(patch).eq("id", "ixc-clientes");
    }

    const duracao_ms = Date.now() - t0;
    console.log(`[ixc-sync-clientes] FIM upserts=${upserts} ultima_pagina=${ultimaPagina} duracao_ms=${duracao_ms} incompleto=${incompleto}`);

    const respBase: Record<string, unknown> = {
      modo,
      rp,
      total_radusuarios: totalRad,
      total_clientes_distintos: totalClientes,
      upserts,
      duracao_ms,
    };
    if (modo === "auto_full_sync" || modo === "incremental") {
      if (totalPaginas !== null) respBase.total_paginas = totalPaginas;
      if (since) respBase.since = since;
      if (incompleto) {
        respBase.incompleto = true;
        respBase.ultima_pagina_processada = ultimaPagina;
        respBase.proxima_pagina = ultimaPagina + 1;
      }
    } else {
      respBase.pagina_inicial = paginaInicial;
      respBase.pagina_final = ultimaPagina;
    }
    respBase.ok = true;

    return new Response(JSON.stringify(respBase), {
      headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[ixc-sync-clientes] ERRO", msg);
    return new Response(JSON.stringify({ ok: false, erro: msg }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 500,
    });
  }
});
