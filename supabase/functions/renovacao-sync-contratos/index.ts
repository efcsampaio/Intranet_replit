// renovacao-sync-contratos
// Sincroniza contratos do IXC (cliente_contrato) para public.contratos_renovacao.
//
// MODOS:
//   { "mode": "full",   "pagina_inicial": 1, "rp": 50 }
//     → paginação completa de contratos com status_contrato=A e status_internet=A.
//     → processa uma página curta por execução e encadeia a próxima;
//        se incompleto, retorna { incompleto: true, ultima_pagina_processada }.
//
//   { "mode": "delta", "since": "2026-06-09 10:00:00" }
//     → puxa apenas contratos com cliente_contrato.ultima_atualizacao > since.
//     → se since não vier, usa max(ixc_ultima_atualizacao) da tabela local.
//
//   { "mode": "manual" }
//     → equivalente a "delta" sem since (atualiza desde a última sync conhecida).
//
// Acesso: requer service_role OU usuário admin/cobranca.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const TIME_BUDGET_MS = 1_500; // evita estourar o limite de CPU do worker
const TIME_BUDGET_RENOVADOS_MS = 25_000; // modo pontual: precisa varrer o período filtrado no IXC
const MAX_PAGINAS_POR_INVOKE_DEFAULT = 1;
const RP_DEFAULT = 50;
const RP_MAX = 100;
const FIDELIDADE_DEFAULT = 12;

async function ixcRequest(apiToken: string, endpoint: string, payload: Record<string, unknown>): Promise<any> {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(apiToken)}`,
    ixcsoft: "listar",
  };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) {
    params.append(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  const res = await fetch(`${IXC_BASE_URL}/${endpoint}`, { method: "POST", headers, body: params.toString() });
  const text = await res.text();
  try { return JSON.parse(text); } catch { throw new Error(`IXC ${endpoint} non-json: ${text.slice(0, 200)}`); }
}

function onlyDigits(s: unknown): string {
  return String(s ?? "").replace(/\D/g, "");
}

function cleanText(v: unknown): string | null {
  const t = String(v ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return !t || t === "0" ? null : t;
}

function toDate(v: unknown): string | null {
  const t = String(v ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
  if (t.startsWith("0000") || t === "0000-00-00") return null;
  return t;
}

function toTimestamp(v: unknown): string | null {
  const t = String(v ?? "").trim();
  if (!t || t.startsWith("0000")) return null;
  // IXC retorna "YYYY-MM-DD HH:MM:SS"; converte para ISO assumindo TZ servidor IXC
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(t)) {
    return t.replace(" ", "T") + "-03:00"; // America/Sao_Paulo
  }
  return null;
}

function toNumber(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function addMonths(dateIso: string, months: number): string {
  const [y, m, d] = dateIso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + months, d));
  return dt.toISOString().slice(0, 10);
}

function currentMonthRangeSP(): { start: string; end: string } {
  const nowSP = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
  const y = nowSP.getFullYear();
  const m = nowSP.getMonth();
  const start = new Date(y, m, 1);
  const end = new Date(y, m + 1, 0);
  const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { start: fmt(start), end: fmt(end) };
}

function computeDerived(dataAtivacao: string | null, dataExpiracao: string | null, dataRenovacaoIxc: string | null, fidelidade: number | null) {
  let efetiva: string | null = null;
  if (dataRenovacaoIxc) efetiva = dataRenovacaoIxc;
  else if (dataExpiracao) efetiva = dataExpiracao;
  else if (dataAtivacao) efetiva = addMonths(dataAtivacao, fidelidade ?? FIDELIDADE_DEFAULT);

  let diasParaVencer: number | null = null;
  let bucket: string = "sem_vencimento";
  if (efetiva) {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const [y, m, d] = efetiva.split("-").map(Number);
    const target = new Date(Date.UTC(y, m - 1, d));
    diasParaVencer = Math.round((target.getTime() - today.getTime()) / 86_400_000);
    if (diasParaVencer < 0) bucket = "vencido";
    else if (diasParaVencer <= 30) bucket = "vence_30d";
    else if (diasParaVencer <= 60) bucket = "vence_60d";
    else if (diasParaVencer <= 90) bucket = "vence_90d";
    else bucket = "acima_90d";
  }

  return { efetiva, diasParaVencer, bucket };
}

function mapContrato(rec: any) {
  const dataAtivacao = toDate(rec.data_ativacao);
  const dataExpiracao = toDate(rec.data_expiracao);
  const dataRenovacaoIxc = toDate(rec.data_renovacao);
  const fidelidade = toNumber(rec.fidelidade);
  const { efetiva, diasParaVencer, bucket } = computeDerived(dataAtivacao, dataExpiracao, dataRenovacaoIxc, fidelidade);

  return {
    ixc_contrato_id: String(rec.id),
    ixc_cliente_id: rec.id_cliente ? String(rec.id_cliente) : null,
    id_filial: rec.id_filial ? String(rec.id_filial) : null,
    plano_nome: cleanText(rec.contrato),
    valor_mensal: null, // valor_mensal não vem em cliente_contrato; pode ser enriquecido depois
    data_assinatura: toDate(rec.data_assinatura),
    data_ativacao: dataAtivacao,
    data_expiracao: dataExpiracao,
    data_renovacao_ixc: dataRenovacaoIxc,
    fidelidade_meses: fidelidade ? Math.round(fidelidade) : null,
    renovacao_automatica: String(rec.renovacao_automatica ?? "").toUpperCase() === "S",
    status_contrato: cleanText(rec.status),
    status_internet: cleanText(rec.status_internet),
    data_renovacao_efetiva: efetiva,
    dias_para_vencer: diasParaVencer,
    bucket_vencimento: bucket,
    ixc_ultima_atualizacao: toTimestamp(rec.ultima_atualizacao),
    synced_at: new Date().toISOString(),
  };
}

async function enrichWithClienteData(admin: any, clienteIds: string[]) {
  if (!clienteIds.length) return new Map<string, any>();
  const map = new Map<string, any>();
  const CHUNK = 200;
  for (let i = 0; i < clienteIds.length; i += CHUNK) {
    const slice = clienteIds.slice(i, i + CHUNK);
    const { data } = await admin
      .from("clientes_ixc")
      .select("id_cliente, nome, cidade, bairro, endereco")
      .in("id_cliente", slice);
    for (const c of data ?? []) {
      // se houver múltiplos contratos por cliente, mantém o primeiro
      if (!map.has(String(c.id_cliente))) map.set(String(c.id_cliente), c);
    }
  }
  return map;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const startedAt = Date.now();

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || "";

    if (!IXC_TOKEN) {
      return new Response(JSON.stringify({ error: "ixc_token_missing" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Auth: aceita service_role (header com SERVICE_ROLE) OU usuário admin/cobranca
    const authHeader = req.headers.get("Authorization") ?? "";
    const isServiceRole = authHeader.includes(SERVICE_ROLE);

    if (!isServiceRole) {
      const userClient = createClient(SUPABASE_URL, ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: { user } } = await userClient.auth.getUser();
      if (!user) {
        return new Response(JSON.stringify({ error: "unauthenticated" }), {
          status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const admin0 = createClient(SUPABASE_URL, SERVICE_ROLE);
      const { data: roles } = await admin0.from("user_roles").select("role").eq("user_id", user.id);
      const allowed = (roles ?? []).some((r: any) => ["admin", "cobranca"].includes(String(r.role)));
      if (!allowed) {
        return new Response(JSON.stringify({ error: "forbidden" }), {
          status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const body = await req.json().catch(() => ({}));
    const mode: string = body?.mode ?? "delta";
    const rp: number = Math.min(Math.max(Number(body?.rp ?? RP_DEFAULT), 10), RP_MAX);
    const maxPaginas: number = mode === "renovados_periodo"
      ? Math.min(Math.max(1, Number(body?.max_paginas ?? 20)), 50)
      : Math.min(Math.max(1, Number(body?.max_paginas ?? MAX_PAGINAS_POR_INVOKE_DEFAULT)), 1);
    const autoChain: boolean = body?.auto_chain === true; // default false: evita cadeia invisível consumindo CPU
    const period = currentMonthRangeSP();
    const dataInicioRenov = String(body?.data_inicio || period.start).slice(0, 10);
    const dataFimRenov = String(body?.data_fim || period.end).slice(0, 10);

    let paginaInicial: number = Math.max(1, Number(body?.pagina_inicial ?? 1));
    let paginaFinal: number | null = body?.pagina_final ? Number(body.pagina_final) : null;

    // Para delta: descobre o "since"
    let since: string | null = null;
    if (mode === "delta" || mode === "manual") {
      since = body?.since ?? null;
      if (!since) {
        const { data: maxRow } = await admin
          .from("contratos_renovacao")
          .select("ixc_ultima_atualizacao")
          .order("ixc_ultima_atualizacao", { ascending: false, nullsFirst: false })
          .limit(1)
          .maybeSingle();
        if (maxRow?.ixc_ultima_atualizacao) {
          // converte ISO de volta para "YYYY-MM-DD HH:MM:SS" no formato IXC
          since = new Date(maxRow.ixc_ultima_atualizacao).toISOString().slice(0, 19).replace("T", " ");
        }
      }
    }

    // Monta payload de filtro IXC: sempre status=A e status_internet=A (escopo do módulo)
    function buildPayload(page: number) {
      const payload: Record<string, unknown> = {
        page: String(page),
        rp: String(rp),
        sortname: "cliente_contrato.id",
        sortorder: "asc",
      };

      if (mode === "renovados_periodo") {
        // Espelha o filtro operacional do IXC: Data renovação no período.
        // Status_acesso=A é essencial: antes a base local misturava contratos
        // preparados/AA com renovados, derrubando o número do card.
        payload.qtype = "cliente_contrato.data_renovacao";
        payload.query = dataInicioRenov;
        payload.oper = ">=";
        payload.grid_param = JSON.stringify([
          { TB: "cliente_contrato.data_renovacao", OP: "<=", P: dataFimRenov },
          { TB: "cliente_contrato.status_internet", OP: "=", P: "A" },
        ]);
      } else if (mode === "full") {
        payload.qtype = "cliente_contrato.status";
        payload.query = "A";
        payload.oper = "=";
        // filtro adicional: status_internet=A via grid_param
        payload.grid_param = JSON.stringify([
          { TB: "cliente_contrato.status_internet", OP: "=", P: "A" },
        ]);
      } else {
        // delta: filtra por ultima_atualizacao
        if (!since) {
          // sem since → primeira sync; força full
          payload.qtype = "cliente_contrato.status";
          payload.query = "A";
          payload.oper = "=";
          payload.grid_param = JSON.stringify([
            { TB: "cliente_contrato.status_internet", OP: "=", P: "A" },
          ]);
        } else {
          payload.qtype = "cliente_contrato.ultima_atualizacao";
          payload.query = since;
          payload.oper = ">";
          payload.grid_param = JSON.stringify([
            { TB: "cliente_contrato.status", OP: "=", P: "A" },
            { TB: "cliente_contrato.status_internet", OP: "=", P: "A" },
          ]);
        }
      }
      return payload;
    }

    let upserted = 0;
    let processed = 0;
    let pagina = paginaInicial;
    let total: number | null = null;
    let lastPageDone = paginaInicial - 1;
    let stopped = false;
    let incompleto = false;
    const renovadosPeriodoIds = new Set<string>();

    let paginasNesteInvoke = 0;
    while (true) {
      const timeBudget = mode === "renovados_periodo" ? TIME_BUDGET_RENOVADOS_MS : TIME_BUDGET_MS;
      if (Date.now() - startedAt > timeBudget) {
        incompleto = true;
        break;
      }
      if (paginasNesteInvoke >= maxPaginas) {
        incompleto = true;
        break;
      }

      const json = await ixcRequest(IXC_TOKEN, "cliente_contrato", buildPayload(pagina));
      const registros: any[] = Array.isArray(json?.registros) ? json.registros : [];
      total = total ?? (json?.total ? Number(json.total) : null);

      if (!registros.length) { stopped = true; break; }

      // Enriquecimento com dados do cliente local
      const clienteIds = Array.from(new Set(registros.map((r) => r.id_cliente ? String(r.id_cliente) : null).filter(Boolean) as string[]));
      const clientesMap = await enrichWithClienteData(admin, clienteIds);

      const payloads = registros.map((rec) => {
        const base = mapContrato(rec);
        const cli = base.ixc_cliente_id ? clientesMap.get(base.ixc_cliente_id) : null;
        const endereco = cleanText(rec.endereco) ?? cli?.endereco ?? null;
        const cidade = cleanText(rec.cidade) ?? cli?.cidade ?? null;
        const bairro = cleanText(rec.bairro) ?? cli?.bairro ?? null;
        const row: Record<string, unknown> = {
          ...base,
          cliente_nome: cli?.nome ?? null,
          cliente_cidade: cidade,
          cliente_bairro: bairro,
          cliente_endereco: endereco,
          raw_ixc: mode === "renovados_periodo" ? rec : null,
        };
        // Regra "renovado" alinhada ao filtro operacional da cobrança:
        // data_renovacao_ixc no período vigente + status_internet ∈ (A, CM, CA, FA).
        const RENOV_STATUS_OK = new Set(["A", "CM", "CA", "FA"]);
        const inPeriod = base.data_renovacao_ixc
          && String(base.data_renovacao_ixc) >= dataInicioRenov
          && String(base.data_renovacao_ixc) <= dataFimRenov;
        const qualifiesRenovado = inPeriod && RENOV_STATUS_OK.has(String(base.status_internet ?? ""));
        if (mode === "renovados_periodo") {
          if (qualifiesRenovado) {
            row.status_negociacao = "renovado";
            if (base.ixc_contrato_id) renovadosPeriodoIds.add(base.ixc_contrato_id);
          }
          // Nunca rebaixa aqui: contratos em AA ou marcados renovado por outra
          // origem (webhook/pilotos) mantêm status_negociacao existente.
          // O rebaixamento seletivo acontece no bloco abaixo, respeitando AA
          // e data_renovacao_efetiva.
        } else if (qualifiesRenovado) {
          // delta/manual: promove para 'renovado' quando qualifica; nunca rebaixa aqui.
          row.status_negociacao = "renovado";
        }
        return row;
      });

      const CHUNK = 200;
      for (let i = 0; i < payloads.length; i += CHUNK) {
        const slice = payloads.slice(i, i + CHUNK);
        const { error } = await admin
          .from("contratos_renovacao")
          .upsert(slice, { onConflict: "ixc_contrato_id" });
        if (error) {
          console.error("[renovacao-sync] upsert error pag", pagina, error.message);
        } else {
          upserted += slice.length;
        }
      }
      processed += registros.length;
      lastPageDone = pagina;
      paginasNesteInvoke += 1;

      if (registros.length < rp) { stopped = true; break; }
      if (paginaFinal && pagina >= paginaFinal) { stopped = true; break; }
      if (total != null && processed >= total) { stopped = true; break; }

      pagina += 1;
    }

    let renewedMarked = 0;
    let staleDemoted = 0;
    if (mode === "renovados_periodo" && !incompleto && renovadosPeriodoIds.size > 0) {
      const ids = Array.from(renovadosPeriodoIds);
      const stamp = new Date().toISOString();
      const { count: markCount } = await admin
        .from("contratos_renovacao")
        .update({ status_negociacao: "renovado", synced_at: stamp }, { count: "exact" })
        .in("ixc_contrato_id", ids);
      renewedMarked = markCount ?? 0;

      // Rebaixa apenas contratos que NÃO estão em AA (Aguardando Assinatura)
      // e que NÃO têm data_renovacao_efetiva recente — evita apagar renovações
      // marcadas por outras origens (webhook WhatsApp, renovacao-check-renewals,
      // pilotos Cecília 72h+) enquanto o IXC ainda não confirmou status_internet.
      const notIn = `(${ids.map((id) => `"${String(id).replace(/"/g, "")}"`).join(",")})`;
      const { count: demoteCount } = await admin
        .from("contratos_renovacao")
        .update({ status_negociacao: "em_negociacao", synced_at: stamp }, { count: "exact" })
        .eq("status_negociacao", "renovado")
        .gte("data_renovacao_ixc", dataInicioRenov)
        .lte("data_renovacao_ixc", dataFimRenov)
        .neq("status_internet", "AA")
        .is("data_renovacao_efetiva", null)
        .not("ixc_contrato_id", "in", notIn);
      staleDemoted = demoteCount ?? 0;
    }

    // Auto-chain: dispara próximo invoke em background se ainda há trabalho
    let chained = false;
    if (incompleto && autoChain && !stopped) {
      try {
        const nextBody = {
          ...body,
          mode,
          pagina_inicial: lastPageDone + 1,
          rp,
          max_paginas: maxPaginas,
          auto_chain: true,
          since,
        };
        const url = `${SUPABASE_URL}/functions/v1/renovacao-sync-contratos`;
        // fire-and-forget
        const p = fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${SERVICE_ROLE}`,
            apikey: SERVICE_ROLE,
          },
          body: JSON.stringify(nextBody),
        }).then((r) => r.text()).catch((e) => console.error("[renovacao-sync] chain fail:", e));
        // @ts-ignore EdgeRuntime global
        if (typeof EdgeRuntime !== "undefined" && EdgeRuntime?.waitUntil) {
          // @ts-ignore
          EdgeRuntime.waitUntil(p);
        }
        chained = true;
      } catch (e) {
        console.error("[renovacao-sync] chain error:", e);
      }
    }

    return new Response(JSON.stringify({
      ok: true,
      mode,
      since,
      data_inicio: mode === "renovados_periodo" ? dataInicioRenov : undefined,
      data_fim: mode === "renovados_periodo" ? dataFimRenov : undefined,
      processed,
      upserted,
      renovados_marcados: renewedMarked,
      obsoletos_rebaixados: staleDemoted,
      ultima_pagina_processada: lastPageDone,
      proxima_pagina: incompleto ? lastPageDone + 1 : null,
      total_ixc: total,
      incompleto,
      stopped,
      chained,
      elapsed_ms: Date.now() - startedAt,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("[renovacao-sync] error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
