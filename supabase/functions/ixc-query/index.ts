// Proxy seguro para a API do IXC Soft (sistemak2.com.br/webservice/v1).
// Padrão validado no projeto K2 Connect:
//   - Auth: Basic base64(DEVLEM1_API_TOKEN)  (token já vem no formato "user:hash")
//   - Body: application/x-www-form-urlencoded
//   - Header extra: ixcsoft: listar
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { loadBlacklist } from "../_shared/blacklist.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";

interface Body {
  action:
    | "ping"
    | "find_client"
    | "get_contracts"
    | "get_tickets"
    | "list_plans"
    | "list_coverage"
    | "list_late_payers"
    | "list_churn"
    | "list_os_instalacao"
    | "get_os_statuses"
    | "count_instalacoes_dia";
  whatsapp?: string;
  cpf?: string;
  client_id?: string | number;
  limit?: number;
  // list_churn
  days_back?: number;        // janela em dias (default 90)
  days_ahead?: number;       // janela futura para OS de instalação
  date_from?: string;        // YYYY-MM-DD (alternativa a days_back)
  date_to?: string;          // YYYY-MM-DD
  exclude_inadimplencia?: boolean; // default true
  page?: number;
  rp?: number;
}

function normalizePhone(raw: string): string[] {
  const digits = raw.replace(/\D/g, "");
  const variants = new Set<string>();
  variants.add(digits);
  if (digits.startsWith("55") && digits.length >= 12) {
    variants.add(digits.slice(2));
  } else if (digits.length >= 10) {
    variants.add("55" + digits);
  }
  if (digits.length === 13 && digits.startsWith("55")) {
    const ddd = digits.slice(2, 4);
    const rest = digits.slice(4);
    if (rest.length === 9 && rest.startsWith("9")) {
      variants.add("55" + ddd + rest.slice(1));
    }
  }
  return [...variants];
}

function normalizeCpf(raw: string): string {
  return raw.replace(/\D/g, "");
}

async function ixcRequest(
  apiToken: string,
  endpoint: string,
  payload: Record<string, unknown>,
  listAll = true,
): Promise<any> {
  const url = `${IXC_BASE_URL}/${endpoint}`;
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(apiToken)}`,
  };
  if (listAll) headers["ixcsoft"] = "listar";

  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(payload)) {
    const strValue = typeof value === "string" ? value : JSON.stringify(value);
    params.append(key, strValue);
  }

  const res = await fetch(url, {
    method: "POST",
    headers,
    body: params.toString(),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(
      `IXC ${endpoint} non-json (HTTP ${res.status}): ${text.slice(0, 300)}`,
    );
  }
  if (!res.ok) {
    throw new Error(
      `IXC ${endpoint} HTTP ${res.status}: ${
        JSON.stringify(json).slice(0, 400)
      }`,
    );
  }
  return json;
}

function formatPhoneMasked(digits: string): string {
  // (11) 93409-6759 ou (11) 3409-6759
  const d = digits.startsWith("55") && digits.length >= 12
    ? digits.slice(2)
    : digits;
  if (d.length === 11) {
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  }
  if (d.length === 10) {
    return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  }
  return d;
}

function buildPhoneFilters(whatsapp: string): Record<string, unknown>[] {
  const variants = normalizePhone(whatsapp);
  const allValues = new Set<string>();
  for (const v of variants) {
    allValues.add(v);
    allValues.add(formatPhoneMasked(v));
  }
  // Mantém somente campos conhecidos do cadastro de cliente: alguns qtypes
  // opcionais do IXC retornam HTML de erro em vez de JSON e derrubam a função.
  const fields = ["cliente.telefone_celular", "cliente.fone"];
  const base = {
    page: "1",
    rp: "5",
    sortname: "cliente.id",
    sortorder: "desc",
  };
  const payloads: Record<string, unknown>[] = [];
  for (const field of fields) {
    for (const value of allValues) {
      if (!value) continue;
      payloads.push({ ...base, qtype: field, query: value, oper: "=" });
    }
  }
  // fallback final: LIKE com últimos 9 dígitos no celular
  const last9 = [...allValues].find((v) => /^\d+$/.test(v) && v.length >= 9);
  if (last9) {
    const tail = last9.slice(-9);
    payloads.push({
      ...base,
      qtype: "cliente.telefone_celular",
      query: `%${tail}%`,
      oper: "L",
    });
  }
  return payloads;
}

function formatCpf(cpf: string): string {
  return cpf.length === 11
    ? `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`
    : cpf;
}

function buildCpfFilters(cpf: string): Record<string, unknown>[] {
  // O IXC pode tratar grid_param como AND; por isso testamos cada variação em
  // chamadas separadas até encontrar o registro, inclusive clientes inativos.
  const formatted = formatCpf(cpf);
  const base = {
    qtype: "cliente.cnpj_cpf",
    page: "1",
    rp: "10",
    sortname: "cliente.id",
    sortorder: "desc",
  };
  return [
    { ...base, query: formatted, oper: "=" },
    { ...base, query: cpf, oper: "=" },
    { ...base, query: formatted, oper: "L" },
    { ...base, query: cpf, oper: "L" },
  ];
}

async function logCall(
  admin: any,
  action: string,
  ok: boolean,
  details: Record<string, unknown>,
) {
  try {
    await admin.from("ixc_query_log").insert({ action, ok, details });
  } catch (e) {
    console.warn("ixc log failed:", e);
  }
}

function cleanText(value: unknown): string | null {
  const text = String(value ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (!text || text === "0" || text === "—") return null;
  return text;
}

function parseMoney(value: unknown): number | null {
  const raw = cleanText(value);
  if (!raw) return null;
  if (typeof value === "number") return value > 0 ? value : null;
  const moneyLike = raw.match(/(?:R\$\s*)?(\d+(?:\.\d{3})*,\d{2}|\d+\.\d{2})/i);
  if (!moneyLike) return null;
  const token = moneyLike[1];
  const normalized = token.includes(",") ? token.replace(/\./g, "").replace(",", ".") : token;
  const n = Number(normalized);
  return n > 0 ? n : null;
}

function normalizeIxcMonthlyValue(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  const normalized = n >= 1000 ? n / 100 : n;
  return Number(normalized.toFixed(2));
}

function monthsBetweenDates(startValue: unknown, endValue: unknown): number | null {
  const startText = cleanText(startValue);
  const endText = cleanText(endValue);
  if (!startText || !endText) return null;
  const start = new Date(`${startText.slice(0, 10)}T00:00:00Z`);
  const end = new Date(`${endText.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return null;
  const days = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86_400_000));
  return Math.max(1, Math.round(days / 30));
}

function extractReceivableMonthlyValue(row: any): number | null {
  const rawValue = normalizeIxcMonthlyValue(parseMoney(row?.valor) ?? parseMoney(row?.valor_cancelado) ?? parseMoney(row?.valor_recebido));
  if (!rawValue) return null;
  const monthSpan = monthsBetweenDates(row?.data_inicial, row?.data_final) ?? 1;
  return Number((rawValue / monthSpan).toFixed(2));
}

function pickMonthlyValue(candidates: Array<number | null | undefined>, receivableMonthly: number | null): number | null {
  for (const value of candidates) {
    const monthlyValue = normalizeIxcMonthlyValue(value);
    if (!monthlyValue) continue;
    if (receivableMonthly && monthlyValue > receivableMonthly * 1.8) continue;
    return monthlyValue;
  }
  return normalizeIxcMonthlyValue(receivableMonthly);
}

function extractPlanSnapshot(row: any): { nome: string | null; valor: number | null } {
  const nameFields = [
    "descricao_aux_plano_venda",
    "descricao_plano",
    "plano",
    "nome_plano",
    "plano_velocidade",
    "contrato",
    "descricao",
    "nome",
    "produto",
    "obs",
    "historico",
  ];
  // IMPORTANTE: usar apenas valores de MENSALIDADE (recorrente unitário).
  // Campos como valor_total / valor_total_plano refletem o total do contrato
  // (mensalidade × meses) e NÃO devem ser usados como mensalidade.
  const valueFields = [
    "mensalidade",
    "valor_mensal",
    "valor_plano",
    "valor_recorrente",
    "valor_assinatura",
    "valor_unitario",
  ];

  let nome: string | null = null;
  for (const field of nameFields) {
    const candidate = cleanText(row?.[field]);
    if (candidate && isNaN(Number(candidate))) {
      nome = candidate;
      break;
    }
  }

  let valor: number | null = null;
  for (const field of valueFields) {
    valor = normalizeIxcMonthlyValue(parseMoney(row?.[field]));
    if (valor) break;
  }
  if (!valor && nome) valor = normalizeIxcMonthlyValue(parseMoney(nome));

  return { nome, valor };
}

function looksLikeInternetPlan(value: unknown): boolean {
  const text = cleanText(value)?.toLowerCase() ?? "";
  return /(fibra|internet|plano|mega|giga|mbps|\b\d+\s*(m|mb|mega|g)\b)/i.test(text);
}

// Rejeita "nomes" de plano que na verdade são status/operações financeiras
// (ex: "CANCELAMENTO", "BAIXA", "ESTORNO", "MULTA", "TAXA", "JUROS").
// Esses textos vêm da obs/histórico do título de baixa/cancelamento e não representam o plano real.
function isJunkPlanName(value: string | null | undefined): boolean {
  if (!value) return true;
  const t = value.trim().toLowerCase();
  if (!t) return true;
  if (/^(cancel|baixa|estorno|multa|taxa|juros|desconto|acordo|renegoc|inadimpl|suspens|bloque|reativ|adesao|ades[aã]o|instala[cç][aã]o|migra[cç][aã]o)/i.test(t)) return true;
  // Texto muito curto sem indicador de plano é suspeito
  if (t.length < 4) return true;
  return false;
}

// Escolhe o primeiro nome de plano "decente" da lista de candidatos.
function pickPlanName(candidates: Array<string | null | undefined>): string | null {
  // 1) prefere o que parece plano de internet
  for (const c of candidates) {
    const v = (c ?? "").trim();
    if (v && !isJunkPlanName(v) && looksLikeInternetPlan(v)) return v;
  }
  // 2) qualquer um que não seja lixo
  for (const c of candidates) {
    const v = (c ?? "").trim();
    if (v && !isJunkPlanName(v)) return v;
  }
  return null;
}

function daysLate(dueValue: unknown, paidValue: unknown): number {
  const dueText = cleanText(dueValue)?.slice(0, 10);
  const paidText = cleanText(paidValue)?.slice(0, 10);
  if (!dueText || !paidText) return 0;
  const due = new Date(`${dueText}T00:00:00Z`);
  const paid = new Date(`${paidText}T00:00:00Z`);
  if (Number.isNaN(due.getTime()) || Number.isNaN(paid.getTime())) return 0;
  return Math.max(0, Math.round((paid.getTime() - due.getTime()) / 86_400_000));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const API_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN");

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

  try {
    if (!API_TOKEN) throw new Error("DEVLEM1_API_TOKEN não configurado");

    const body = (await req.json()) as Body;
    const action = body.action;
    if (!action) throw new Error("action é obrigatório");

    // ---------------- LIST OS INSTALACAO ----------------
    if (action === "list_os_instalacao") {
      const daysAhead = Math.max(1, Math.min(Number(body.days_ahead ?? 7), 60));
      const today = new Date();
      const end = new Date(today.getTime() + daysAhead * 86400000);
      const fmt = (d: Date) => d.toISOString().slice(0, 10); // yyyy-MM-dd
      const dataInicio = fmt(today);
      const dataFim = fmt(end);

      try {
        // 1) Busca OS com data_agenda no range (filtro de status aplicado em código)
        const r = await ixcRequest(API_TOKEN, "su_oss_chamado", {
          qtype: "data_agenda",
          query: "",
          sortname: "su_oss_chamado.data_agenda",
          sortorder: "asc",
          page: "1",
          rp: "5000",
          grid_param: JSON.stringify([
            { TB: "su_oss_chamado.data_agenda", OP: ">=", P: `${dataInicio} 00:00:00` },
            { TB: "su_oss_chamado.data_agenda", OP: "<=", P: `${dataFim} 23:59:59` },
          ]),
        });
        const records: any[] = Array.isArray(r?.registros) ? r.registros : [];

        // 2) Filtra apenas OS de instalação por id_assunto.
        // EX (Execução) e F (Finalizada) continuam aparecendo na agenda — clientes já
        // instalados no dia precisam ser refletidos com status "Finalizada".
        // Apenas C (Cancelada) é excluída.
        const INSTALL_ASSUNTO_IDS = ["7", "27", "32", "65", "83"];
        const STATUS_EXCLUIR = new Set(["C"]);
        const installs = records.filter((t) =>
          INSTALL_ASSUNTO_IDS.includes(String(t.id_assunto)) &&
          !STATUS_EXCLUIR.has(String(t.status ?? "").toUpperCase())
        );
        // 3) Enriquece com dados do cliente (nome, telefone, cidade) e técnico
        const clientIds = [
          ...new Set(installs.map((t) => t.id_cliente).filter(Boolean).map(String)),
        ];
        // No IXC o "Colaborador responsável" da OS é id_responsavel_tecnico.
        // id_tecnico costuma apontar para um setor/grupo (ex: "INSTALAÇÃO - K2"),
        // por isso priorizamos o responsável.
        const pickTecId = (t: any) =>
          t.id_responsavel_tecnico ??
          t.id_responsavel ??
          t.id_funcionario ??
          t.id_tecnico ??
          null;
        const tecnicoIds = [
          ...new Set(
            installs
              .map(pickTecId)
              .filter(Boolean)
              .map(String),
          ),
        ];

        const fetchOne = async (endpoint: string, idField: string, id: string) => {
          try {
            const r = await ixcRequest(API_TOKEN, endpoint, {
              qtype: idField,
              query: id,
              oper: "=",
              page: "1",
              rp: "1",
            });
            return r?.registros?.[0] ?? null;
          } catch (_) { return null; }
        };

        const clientMap: Record<string, any> = {};
        await Promise.all(clientIds.map(async (id) => {
          const c = await fetchOne("cliente", "cliente.id", id);
          if (c) clientMap[String(c.id ?? id)] = c;
        }));

        const cidadeIds = [
          ...new Set(
            Object.values(clientMap)
              .map((c: any) => c.cidade ?? c.id_cidade)
              .filter(Boolean)
              .map(String),
          ),
        ];
        const cidadeMap: Record<string, string> = {};
        await Promise.all(cidadeIds.map(async (id) => {
          const c = await fetchOne("cidade", "cidade.id", id);
          if (c) cidadeMap[String(c.id ?? id)] = c.nome ?? c.cidade ?? "";
        }));

        const tecnicoMap: Record<string, string> = {};
        await Promise.all(tecnicoIds.map(async (id) => {
          const f = await fetchOne("funcionarios", "funcionarios.id", id);
          if (f) tecnicoMap[String(f.id ?? id)] = f.funcionario ?? f.nome ?? "";
        }));

        const onlyDigits = (s: any) => String(s ?? "").replace(/\D+/g, "");

        // Mapeia o campo "Melhor horário agendamento" (aba Principal da OS no IXC)
        // para os buckets que a Agenda usa. Esta é a fonte oficial — não derivar
        // mais período de horários livres.
        const mapMelhorHorario = (raw: unknown): string | null => {
          const s = String(raw ?? "")
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .trim();
          if (!s || s === "0") return null;
          if (s.startsWith("manha") || s === "m") return "Manhã";
          if (s.startsWith("tarde") || s === "t") return "Tarde";
          if (s.startsWith("noite") || s === "n") return "Noite";
          if (s.startsWith("qualquer") || s === "q" || s === "l" || s.startsWith("livre")) return "Qualquer";
          // Códigos numéricos usados por algumas bases
          if (s === "1") return "Manhã";
          if (s === "2") return "Tarde";
          if (s === "3") return "Noite";
          if (s === "4") return "Qualquer";
          return null;
        };

        const os = installs
          .map((t: any) => {
            const cli = clientMap[String(t.id_cliente)] ?? {};
            const phone =
              onlyDigits(cli.telefone_celular) ||
              onlyDigits(cli.whatsapp) ||
              onlyDigits(cli.telefone_primario) ||
              onlyDigits(cli.fone) ||
              "";
            const cidadeId = cli.cidade ?? cli.id_cidade;
            const city = cidadeId ? (cidadeMap[String(cidadeId)] ?? "") : "";

            // Datas/horas reais do agendamento vindas do IXC. Algumas bases usam
            // data_agenda em vez de data_hora_agendamento; sem esse fallback a OS
            // era filtrada como sem data e não atualizava técnico/status.
            const dhInicio = String(
              t.data_hora_agendamento ??
              t.data_agenda ??
              t.data_reservada ??
              t.data_agendamento ??
              "",
            ).trim();
            const dhFim = String(
              t.data_fechamento ??
              t.data_final ??
              t.data_hora_final ??
              t.data_hora_finalizacao ??
              t.data_finalizacao ??
              t.data_hora_final_agendamento ??
              t.data_fim_agendamento ??
              t.data_final_agendamento ??
              "",
            ).trim();
            const data = dhInicio.slice(0, 10);
            const horaInicio = dhInicio.length > 10 ? dhInicio.slice(11, 19) : "00:00:00";
            const horaFim = dhFim.length > 10 ? dhFim.slice(11, 19) : null;
            const scheduled_at = data ? `${data}T${horaInicio || "00:00:00"}` : "";
            const periodo =
              mapMelhorHorario(
                t.melhor_horario_agenda ??
                  t.melhor_horario_agendamento ??
                  t.melhor_horario ??
                  t.best_time ??
                  t.horario_preferencial,
              );
            const tecId = pickTecId(t);
            return {
              os_id: String(t.id),
              client_id: String(t.id_cliente ?? ""),
              client_name: cli.razao ?? cli.nome ?? cli.fantasia ?? "Cliente",
              phone,
              city,
              scheduled_at,
              periodo,
              hora_inicio: horaInicio || null,
              hora_fim: horaFim,
              tecnico_name: tecId ? (tecnicoMap[String(tecId)] ?? null) : null,
              tecnico_id: tecId ? String(tecId) : null,
              status_ixc: String(t.status ?? "").toUpperCase() || null,
              endereco: String(t.endereco ?? cli.endereco ?? "").trim() || null,
              numero: String(t.numero ?? cli.numero ?? "").trim() || null,
              bairro: String(t.bairro ?? cli.bairro ?? "").trim() || null,
            };
          })
          .filter((o) => o.os_id && o.client_id && o.scheduled_at);

        await logCall(admin, "list_os_instalacao", true, {
          range: { dataInicio, dataFim },
          fetched: records.length,
          installs: installs.length,
          mapped: os.length,
        });

        return new Response(
          JSON.stringify({ ok: true, os }),
          {
            status: 200,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        );
      } catch (e: any) {
        await logCall(admin, "list_os_instalacao", false, { error: String(e?.message ?? e) });
        return new Response(
          JSON.stringify({ ok: true, os: [], ixc_error: String(e?.message ?? e).slice(0, 200) }),
          {
            status: 200,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        );
      }
    }

    if (action === "get_os_statuses") {
      const ids: string[] = Array.isArray((body as any).os_ids)
        ? (body as any).os_ids.map((x: any) => String(x).trim()).filter(Boolean)
        : [];
      if (!ids.length) {
        return new Response(JSON.stringify({ ok: true, statuses: {} }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      try {
        const statuses: Record<string, string | null> = {};
        // IXC aceita IN via query CSV com qtype=su_oss_chamado.id
        const chunkSize = 100;
        for (let i = 0; i < ids.length; i += chunkSize) {
          const chunk = ids.slice(i, i + chunkSize);
          const r = await ixcRequest(API_TOKEN, "su_oss_chamado", {
            qtype: "su_oss_chamado.id",
            query: chunk.join(","),
            oper: "IN",
            page: "1",
            rp: String(chunk.length),
          });
          const recs: any[] = Array.isArray(r?.registros) ? r.registros : [];
          for (const t of recs) {
            statuses[String(t.id)] =
              String(t.status ?? "").toUpperCase() || null;
          }
          for (const id of chunk) {
            if (!(id in statuses)) statuses[id] = null;
          }
        }
        return new Response(JSON.stringify({ ok: true, statuses }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      } catch (e: any) {
        return new Response(
          JSON.stringify({ ok: false, error: String(e?.message ?? e) }),
          {
            status: 200,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        );
      }
    }


    // ---------------- PING ----------------
    if (action === "ping") {
      const r = await ixcRequest(API_TOKEN, "cliente", {
        qtype: "cliente.id",
        query: "1",
        oper: "=",
        page: "1",
        rp: "1",
      });
      await logCall(admin, "ping", true, { type: r?.type });
      return new Response(
        JSON.stringify({ ok: true, type: r?.type, total: r?.total }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // ---------------- FIND CLIENT ----------------
    if (action === "find_client") {
      let payload: Record<string, unknown> | null = null;
      let attemptedPayloads: Record<string, unknown>[] = [];
      let mode = "";
      if (body.whatsapp) {
        attemptedPayloads = buildPhoneFilters(body.whatsapp);
        payload = attemptedPayloads[0] ?? null;
        mode = "phone";
      } else if (body.cpf) {
        attemptedPayloads = buildCpfFilters(normalizeCpf(body.cpf));
        payload = attemptedPayloads[0];
        mode = "cpf";
      }
      if (!payload) throw new Error("whatsapp ou cpf são obrigatórios");

      let r: any = null;
      let records: any[] = [];
      const errors: string[] = [];
      for (const currentPayload of attemptedPayloads) {
        payload = currentPayload;
        try {
          r = await ixcRequest(API_TOKEN, "cliente", currentPayload);
          records = Array.isArray(r?.registros) ? r.registros : [];
          if (records.length > 0) break;
        } catch (e) {
          errors.push(
            `${currentPayload.qtype}=${currentPayload.query}: ${
              (e instanceof Error ? e.message : String(e)).slice(0, 120)
            }`,
          );
          continue;
        }
      }
      const found = records.length > 0;

      // DEBUG: se não achou via CPF, tenta uma 2ª chamada SEM filtro pra confirmar
      // que o usuário API tem acesso ao módulo (e ver formato real do CPF na base)
      let debugSample: any = null;
      if (!found && mode === "cpf") {
        try {
          const sample = await ixcRequest(API_TOKEN, "cliente", {
            qtype: "cliente.id",
            query: "0",
            oper: ">",
            page: "1",
            rp: "3",
            sortname: "cliente.id",
            sortorder: "desc",
          });
          debugSample = {
            sample_total: sample?.total,
            sample_cpfs: (sample?.registros ?? []).map((c: any) => ({
              id: c.id,
              cnpj_cpf: c.cnpj_cpf,
              ativo: c.ativo,
            })),
          };
        } catch (e) {
          debugSample = { sample_error: String(e) };
        }
      }

      const client = found
        ? {
          id: records[0].id,
          razao: records[0].razao,
          cnpj_cpf: records[0].cnpj_cpf,
          email: records[0].email,
          telefone_celular: records[0].telefone_celular,
          ativo: records[0].ativo,
          cidade: records[0].cidade,
          bairro: records[0].bairro,
          data_cadastro: records[0].data_cadastro,
        }
        : null;

      await logCall(admin, "find_client", found, {
        mode,
        total: r?.total,
        client_id: client?.id ?? null,
        payload_used: payload,
        attempted_payloads: attemptedPayloads,
        ixc_raw_keys: Object.keys(r ?? {}),
        ixc_message: r?.message ?? r?.mensagem ?? null,
        debug: debugSample,
        attempt_errors: errors.length ? errors : undefined,
      });

      return new Response(
        JSON.stringify({ ok: true, found, client, total: r?.total }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // ---------------- GET CONTRACTS ----------------
    if (action === "get_contracts") {
      if (!body.client_id) throw new Error("client_id obrigatório");
      const r = await ixcRequest(API_TOKEN, "cliente_contrato", {
        qtype: "cliente_contrato.id_cliente",
        query: String(body.client_id),
        oper: "=",
        page: "1",
        rp: "20",
        sortname: "cliente_contrato.id",
        sortorder: "desc",
      });
      const records = Array.isArray(r?.registros) ? r.registros : [];
      const contracts = records.map((c: any) => ({
        id: c.id,
        status: c.status,
        status_internet: c.status_internet,
        id_vd_contrato: c.id_vd_contrato,
        id_contrato_pai: c.id_contrato_pai,
        data_ativacao: c.data_ativacao,
        data_cancelamento: c.data_cancelamento,
        motivo_cancelamento: c.motivo_cancelamento,
        obs_cancelamento: c.obs_cancelamento ?? c.obs,
        plano_velocidade: c.plano_velocidade ?? c.id_vd_contrato,
        endereco: `${c.endereco ?? ""} ${c.numero ?? ""}, ${c.bairro ?? ""}, ${
          c.cidade ?? ""
        }`.trim(),
      }));
      await logCall(admin, "get_contracts", true, {
        client_id: body.client_id,
        count: contracts.length,
      });
      return new Response(
        JSON.stringify({ ok: true, contracts, total: r?.total }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // ---------------- GET TICKETS (apenas técnicos, últimos 12 meses) ----------------
    if (action === "get_tickets") {
      if (!body.client_id) throw new Error("client_id obrigatório");
      const limit = Math.min(body.limit ?? 100, 200);

      // Janela de 12 meses (filtro server-side para reduzir payload)
      const cutoffDate = new Date(Date.now() - 365 * 86400000)
        .toISOString()
        .slice(0, 10);

      const r = await ixcRequest(API_TOKEN, "su_oss_chamado", {
        qtype: "su_oss_chamado.id_cliente",
        query: String(body.client_id),
        oper: "=",
        page: "1",
        rp: String(limit),
        sortname: "su_oss_chamado.id",
        sortorder: "desc",
        grid_param: JSON.stringify([
          { TB: "su_oss_chamado.data_abertura", OP: ">=", P: cutoffDate },
        ]),
      });
      const records = Array.isArray(r?.registros) ? r.registros : [];

      // Resolve nomes de assunto e setor para classificar como técnico
      const assuntoIds = [
        ...new Set(records.map((t: any) => t.id_assunto).filter(Boolean).map(String)),
      ];
      const setorIds = [
        ...new Set(records.map((t: any) => t.setor ?? t.id_setor).filter(Boolean).map(String)),
      ];

      const assuntoMap: Record<string, string> = {};
      const setorMap: Record<string, string> = {};

      if (assuntoIds.length) {
        try {
          const ra = await ixcRequest(API_TOKEN, "su_oss_assunto", {
            qtype: "su_oss_assunto.id",
            query: assuntoIds.join(","),
            oper: "in",
            page: "1",
            rp: String(assuntoIds.length),
          });
          for (const a of ra?.registros ?? []) {
            assuntoMap[String(a.id)] = a.assunto ?? a.descricao ?? "";
          }
        } catch (_) { /* ignore */ }
      }

      if (setorIds.length) {
        try {
          const rs = await ixcRequest(API_TOKEN, "su_oss_setor", {
            qtype: "su_oss_setor.id",
            query: setorIds.join(","),
            oper: "in",
            page: "1",
            rp: String(setorIds.length),
          });
          for (const s of rs?.registros ?? []) {
            setorMap[String(s.id)] = s.setor ?? s.descricao ?? s.nome ?? "";
          }
        } catch (_) { /* ignore */ }
      }

      // Considera "técnico" se assunto ou setor contiver termos típicos de suporte técnico
      const TECH_REGEX = /(t[ée]cnic|suporte|conex[aã]o|sem\s*sinal|sem\s*internet|lent[ai]d[ãa]o|lento|wi-?fi|roteador|onu|fibra|oscila|queda|instabilidade|enlace|rompimento|reparo|manuten[cç][aã]o|configura[cç][aã]o)/i;

      // Exclui tickets de retirada/desinstalação de equipamento (não revelam motivo de churn)
      const EXCLUDE_REGEX = /(retirad[ao]|desinstala|recolh|devolu[cç][aã]o|recolhiment|busca\s*de\s*equip|retir[ao]\s*de\s*equip|cancelament)/i;

      const enriched = records.map((t: any) => {
        const assuntoNome = assuntoMap[String(t.id_assunto)] ?? "";
        const setorNome = setorMap[String(t.setor ?? t.id_setor)] ?? "";
        const titulo = t.titulo ?? "";
        const mensagem = t.mensagem ?? "";
        const haystack = `${assuntoNome} ${setorNome} ${titulo} ${mensagem}`;
        const isExcluded = EXCLUDE_REGEX.test(haystack);
        const isTech = !isExcluded && (
          TECH_REGEX.test(assuntoNome) ||
          TECH_REGEX.test(setorNome) ||
          TECH_REGEX.test(titulo) ||
          TECH_REGEX.test(mensagem)
        );
        return {
          id: t.id,
          status: t.status,
          assunto: assuntoNome || (t.id_assunto ? `#${t.id_assunto}` : null),
          titulo,
          mensagem: String(mensagem).slice(0, 500),
          data_abertura: t.data_abertura ?? t.data,
          data_finalizacao: t.data_final,
          setor: setorNome || t.setor || null,
          is_technical: isTech,
        };
      });

      const tickets = enriched.filter((t: any) => t.is_technical);

      await logCall(admin, "get_tickets", true, {
        client_id: body.client_id,
        total_raw: records.length,
        count_technical: tickets.length,
      });
      return new Response(
        JSON.stringify({ ok: true, tickets, total: tickets.length, total_raw: records.length }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // ---------------- LIST PLANS ----------------
    if (action === "list_plans") {
      // Tenta várias tabelas conhecidas do IXC até achar uma que o token tenha acesso.
      // No IXC, "produtos" agrupa tudo. Plano de internet = tipo "S" (serviço) e ativo "S".
      const attempts: Array<{ table: string; params: Record<string, string>; label: string }> = [
        {
          label: "produtos tipo=S ativo=S",
          table: "produtos",
          params: {
            qtype: "produtos.tipo",
            query: "S",
            oper: "=",
            grid_param: JSON.stringify([{ TB: "produtos.ativo", OP: "=", P: "S" }]),
            page: "1",
            rp: "200",
            sortname: "produtos.descricao",
            sortorder: "asc",
          },
        },
        {
          label: "produtos tipo=S",
          table: "produtos",
          params: { qtype: "produtos.tipo", query: "S", oper: "=", page: "1", rp: "200" },
        },
      ];

      let plans: any[] = [];
      let usedLabel = "";
      let lastTotal: any = null;
      const errors: string[] = [];
      const rawSamples: any[] = [];

      for (const att of attempts) {
        try {
          const r = await ixcRequest(API_TOKEN, att.table, att.params);
          const records = Array.isArray(r?.registros) ? r.registros : [];
          lastTotal = r?.total;
          rawSamples.push({
            label: att.label,
            total: r?.total,
            type: r?.type,
            message: r?.message,
            keys: r && typeof r === "object" ? Object.keys(r) : null,
            sample: records[0] ?? null,
          });
          if (records.length > 0) {
            plans = records
              .filter((p: any) => (p.ativo ?? "S") === "S")
              .map((p: any) => ({
                id: p.id,
                nome: p.descricao ?? p.nome,
                valor: Number(p.valor ?? p.preco_venda ?? p.preco ?? 0) || (p.valor ?? null),
                tipo: p.tipo,
                codigo: p.codigo_barras ?? p.codigo,
                ativo: p.ativo,
              }));
            usedLabel = att.label;
            break;
          }
        } catch (e) {
          errors.push(`${att.label}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }

      await logCall(admin, "list_plans", true, {
        count: plans.length,
        used: usedLabel,
        attempts_failed: errors,
        raw_samples: rawSamples,
      });
      return new Response(
        JSON.stringify({ ok: true, plans, total: lastTotal, source: usedLabel }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // ---------------- LIST COVERAGE (cidades/áreas atendidas) ----------------
    if (action === "list_coverage") {
      // Fonte da verdade: cidades onde temos clientes ATIVOS no nosso banco.
      // (O endpoint IXC `cidade` lista milhares de municípios cadastrados —
      // não reflete cobertura real e levava o bot a negar cidades atendidas.)
      const { data, error } = await admin
        .from("clientes_ixc")
        .select("cidade, status_internet")
        .not("cidade", "is", null);

      if (error) {
        await logCall(admin, "list_coverage", false, { error: error.message });
        return new Response(
          JSON.stringify({ ok: false, error: error.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

      const counts = new Map<string, { ativos: number; total: number }>();
      for (const row of data ?? []) {
        const nome = (row.cidade ?? "").trim();
        if (!nome) continue;
        const key = nome.toLowerCase();
        const cur = counts.get(key) ?? { ativos: 0, total: 0 };
        cur.total += 1;
        if (row.status_internet === "A") cur.ativos += 1;
        counts.set(key, cur);
      }

      // Considera cobertura quando há pelo menos 5 clientes ativos.
      // (Filtra cidades com 1-2 clientes "fantasma" cadastrados fora da área.)
      const cities = Array.from(counts.entries())
        .filter(([, v]) => v.ativos >= 5)
        .map(([key, v]) => ({
          nome: key.replace(/\b\w/g, (c) => c.toUpperCase()),
          ativos: v.ativos,
          total: v.total,
        }))
        .sort((a, b) => b.ativos - a.ativos);

      await logCall(admin, "list_coverage", true, { count: cities.length });
      return new Response(
        JSON.stringify({ ok: true, cities, total: cities.length, source: "clientes_ixc_ativos" }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // ---------------- LIST LATE PAYERS (clientes que pagam em atraso) ----------------
    if (action === "list_late_payers") {
      const daysBack = body.days_back ?? 90;
      const today = new Date();
      const fromDate = body.date_from ?? (() => {
        const d = new Date();
        d.setDate(d.getDate() - daysBack);
        return d.toISOString().slice(0, 10);
      })();
      const toDate = body.date_to ?? today.toISOString().slice(0, 10);
      const limit = Math.min(body.limit ?? 50, 100);
      const rp = Math.min(body.rp ?? 300, 1000);
      const grid = JSON.stringify([
        { TB: "fn_areceber.baixa_data", OP: ">=", P: `${fromDate} 00:00:00` },
        { TB: "fn_areceber.baixa_data", OP: "<=", P: `${toDate} 23:59:59` },
        { TB: "fn_areceber.status", OP: "=", P: "R" },
      ]);

      let page = 1;
      let totalGeral = Number.POSITIVE_INFINITY;
      let acumulados = 0;
      const MAX_RECORDS = 3000;
      const byClient = new Map<string, {
        cliente_id: string;
        titulos_atrasados: number;
        titulos_pagos: number;
        dias_atraso_total: number;
        maior_atraso_dias: number;
        valor_atrasado_total: number;
        ultimo_vencimento: string | null;
        ultimo_pagamento: string | null;
      }>();

      while (acumulados < totalGeral && acumulados < MAX_RECORDS && page <= 10) {
        const r = await ixcRequest(API_TOKEN, "fn_areceber", {
          qtype: "fn_areceber.id",
          query: "",
          session: "1",
          page: String(page),
          rp: String(rp),
          sortname: "fn_areceber.baixa_data",
          sortorder: "desc",
          grid_param: grid,
        });
        const records = Array.isArray(r?.registros) ? r.registros : [];
        if (page === 1) totalGeral = Number(r?.total ?? records.length) || records.length;
        if (!records.length) break;
        for (const row of records) {
          const clienteId = String(row.id_cliente ?? row.cliente_id ?? "").trim();
          if (!clienteId) continue;
          const venc = row.data_vencimento ?? row.vencimento ?? row.data;
          const pago = row.baixa_data ?? row.pagamento_data ?? row.data_pagamento ?? row.credito_data;
          const atrasoDias = daysLate(venc, pago);
          let agg = byClient.get(clienteId);
          if (!agg) {
            agg = { cliente_id: clienteId, titulos_atrasados: 0, titulos_pagos: 0, dias_atraso_total: 0, maior_atraso_dias: 0, valor_atrasado_total: 0, ultimo_vencimento: null, ultimo_pagamento: null };
            byClient.set(clienteId, agg);
          }
          agg.titulos_pagos += 1;
          if (atrasoDias > 0) {
            agg.titulos_atrasados += 1;
            agg.dias_atraso_total += atrasoDias;
            agg.maior_atraso_dias = Math.max(agg.maior_atraso_dias, atrasoDias);
            agg.valor_atrasado_total += parseMoney(row.pagamento_valor) ?? parseMoney(row.valor_recebido) ?? parseMoney(row.valor) ?? 0;
            agg.ultimo_vencimento = cleanText(venc)?.slice(0, 10) ?? agg.ultimo_vencimento;
            agg.ultimo_pagamento = cleanText(pago)?.slice(0, 10) ?? agg.ultimo_pagamento;
          }
        }
        acumulados += records.length;
        if (records.length < rp) break;
        page += 1;
      }

      const latePayers = Array.from(byClient.values())
        .filter((x) => x.titulos_atrasados > 0)
        .map((x) => ({
          ...x,
          frequencia_atraso_pct: x.titulos_pagos > 0 ? Math.round((x.titulos_atrasados / x.titulos_pagos) * 100) : 0,
          media_atraso_dias: x.titulos_atrasados > 0 ? Number((x.dias_atraso_total / x.titulos_atrasados).toFixed(1)) : 0,
        }))
        .sort((a, b) => b.titulos_atrasados - a.titulos_atrasados || b.frequencia_atraso_pct - a.frequencia_atraso_pct || b.media_atraso_dias - a.media_atraso_dias)
        .slice(0, limit);

      const CONCURRENCY = 8;
      for (let i = 0; i < latePayers.length; i += CONCURRENCY) {
        const batch = latePayers.slice(i, i + CONCURRENCY);
        await Promise.all(batch.map(async (item: any) => {
          try {
            const cr = await ixcRequest(API_TOKEN, "cliente", { qtype: "cliente.id", query: item.cliente_id, oper: "=", page: "1", rp: "1" });
            const c = Array.isArray(cr?.registros) ? cr.registros[0] : null;
            item.cliente = cleanText(c?.razao) ?? cleanText(c?.nome) ?? cleanText(c?.fantasia) ?? `Cliente ${item.cliente_id}`;
            item.telefone = cleanText(c?.telefone_celular) ?? cleanText(c?.fone) ?? null;
            item.cidade = cleanText(c?.cidade) ?? null;
          } catch {
            item.cliente = `Cliente ${item.cliente_id}`;
          }
        }));
      }

      await logCall(admin, "list_late_payers", true, { count: latePayers.length, fromDate, toDate, scanned: acumulados });
      return new Response(JSON.stringify({ ok: true, late_payers: latePayers, total: latePayers.length, scanned: acumulados, filters: { date_from: fromDate, date_to: toDate } }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---------------- LIST CHURN (cancelados últimos N dias) ----------------
    if (action === "list_churn") {
      const daysBack = body.days_back ?? 90;
      const today = new Date();
      const fromDate = body.date_from ?? (() => {
        const d = new Date();
        d.setDate(d.getDate() - daysBack);
        return d.toISOString().slice(0, 10);
      })();
      const toDate = body.date_to ?? today.toISOString().slice(0, 10);
      const excludeInad = body.exclude_inadimplencia !== false; // default true
      const page = body.page ?? 1;
      const rp = Math.min(body.rp ?? 100, 300);
      // Quando o cliente não passa page, paginamos automaticamente até o fim (até MAX_RECORDS).
      const autoPaginate = body.page === undefined;
      const MAX_RECORDS = 5000;

      const gridParams: any[] = [
        { TB: "cliente_contrato.status_internet", OP: "=", P: "D" },
        { TB: "cliente_contrato.data_cancelamento", OP: ">=", P: fromDate },
        { TB: "cliente_contrato.data_cancelamento", OP: "<=", P: toDate },
      ];

      const fetchPage = async (p: number) => ixcRequest(API_TOKEN, "cliente_contrato", {
        qtype: "cliente_contrato.status",
        query: "I",
        oper: "=",
        grid_param: JSON.stringify(gridParams),
        page: String(p),
        rp: String(rp),
        sortname: "cliente_contrato.data_cancelamento",
        sortorder: "desc",
      });

      const r = await fetchPage(page);
      let records: any[] = Array.isArray(r?.registros) ? r.registros : [];
      const total = Number(r?.total ?? records.length);
      if (autoPaginate && total > records.length && records.length > 0) {
        const totalPages = Math.min(Math.ceil(total / rp), Math.ceil(MAX_RECORDS / rp));
        for (let p = 2; p <= totalPages && records.length < MAX_RECORDS; p++) {
          const rp2 = await fetchPage(p);
          const more = Array.isArray(rp2?.registros) ? rp2.registros : [];
          if (more.length === 0) break;
          records = records.concat(more);
        }
        if (records.length > MAX_RECORDS) records = records.slice(0, MAX_RECORDS);
        console.log(`[list_churn] paginated: total=${total}, fetched=${records.length} (max=${MAX_RECORDS})`);
      }

      // DEBUG: amostra de campos do contrato pra entender de onde extrair plano
      if (records[0]) {
        const sample = records[0];
        console.log("[list_churn] sample contract keys:", Object.keys(sample).join(","));
        console.log("[list_churn] sample plano fields:", JSON.stringify({
          id_produto_assinatura: sample.id_produto_assinatura,
          id_produto: sample.id_produto,
          id_produto_servico: sample.id_produto_servico,
          produto: sample.produto,
          id_vd_contrato: sample.id_vd_contrato,
          plano_velocidade: sample.plano_velocidade,
          mensalidade: sample.mensalidade,
          valor: sample.valor,
          descricao: sample.descricao,
          descricao_aux_plano_venda: sample.descricao_aux_plano_venda,
          extracted_plan_snapshot: extractPlanSnapshot(sample),
        }));
      }

      // Coleta dos client_ids únicos para enriquecer com nome/telefone/cidade
      const clientIds = [...new Set(records.map((c: any) => String(c.id_cliente)).filter(Boolean))];
      const clientsMap = new Map<string, any>();
      let enrichErrors = 0;

      // O IXC NÃO aceita oper "I" (IN) com lista — devolve HTML de erro.
      // Solução: buscar 1 por 1 com oper "=" (rápido em paralelo, em lotes).
      const CONCURRENCY = 8;
      for (let i = 0; i < clientIds.length; i += CONCURRENCY) {
        const batch = clientIds.slice(i, i + CONCURRENCY);
        await Promise.all(
          batch.map(async (cid) => {
            try {
              const cr = await ixcRequest(API_TOKEN, "cliente", {
                qtype: "cliente.id",
                query: cid,
                oper: "=",
                page: "1",
                rp: "1",
              });
              const cregs = Array.isArray(cr?.registros) ? cr.registros : [];
              if (cregs[0]) clientsMap.set(String(cregs[0].id), cregs[0]);
            } catch (e) {
              enrichErrors++;
            }
          }),
        );
      }

      // Detecta clientes que JÁ VOLTARAM para a base (têm contrato ativo / não-desativado).
      // Para cada client_id, busca contratos e verifica se algum tem status_internet diferente de "D".
      const returnedClients = new Set<string>();
      for (let i = 0; i < clientIds.length; i += CONCURRENCY) {
        const batch = clientIds.slice(i, i + CONCURRENCY);
        await Promise.all(
          batch.map(async (cid) => {
            try {
              const ar = await ixcRequest(API_TOKEN, "cliente_contrato", {
                qtype: "cliente_contrato.id_cliente",
                query: cid,
                oper: "=",
                page: "1",
                rp: "50",
                sortname: "cliente_contrato.id",
                sortorder: "desc",
              });
              const aregs = Array.isArray(ar?.registros) ? ar.registros : [];
              // status_internet: A=ativo, D=desativado, CM=corte manual, etc.
              // Qualquer contrato com status_internet != "D" significa que o cliente voltou para a base.
              const hasActive = aregs.some((r: any) => {
                const si = String(r.status_internet ?? "").toUpperCase().trim();
                return si && si !== "D";
              });
              if (hasActive) returnedClients.add(cid);
            } catch {
              // ignore - se falhar, mantém o cliente na lista
            }
          }),
        );
      }
      console.log(`[list_churn] clientes que já retornaram para a base: ${returnedClients.size}/${clientIds.length}`);

      // Enriquecer cidade: o campo `cidade` no cliente é um ID; precisamos do nome.
      const churnCidadeIds = [
        ...new Set(
          [...clientsMap.values()]
            .map((c: any) => c?.cidade ?? c?.id_cidade)
            .filter(Boolean)
            .map(String),
        ),
      ];
      const churnCidadeMap = new Map<string, string>();
      for (let i = 0; i < churnCidadeIds.length; i += CONCURRENCY) {
        const batch = churnCidadeIds.slice(i, i + CONCURRENCY);
        await Promise.all(
          batch.map(async (cid) => {
            try {
              const cr = await ixcRequest(API_TOKEN, "cidade", {
                qtype: "cidade.id",
                query: cid,
                oper: "=",
                page: "1",
                rp: "1",
              });
              const cregs = Array.isArray(cr?.registros) ? cr.registros : [];
              if (cregs[0]) churnCidadeMap.set(String(cregs[0].id ?? cid), cregs[0].nome ?? cregs[0].cidade ?? "");
            } catch {
              // ignore
            }
          }),
        );
      }
      console.log(`[list_churn] cidades resolvidas: ${churnCidadeMap.size}/${churnCidadeIds.length}`);

      // Enriquecer nomes de planos. Estratégia em camadas:
      // 1) id_produto* no contrato → tabela `produtos`
      // 2) Login PPPoE (radusuarios) vinculado ao contrato → id_plano → `radgrupos`
      const productIds: string[] = [...new Set<string>(
        records
          .map((c: any) => String(
            c.id_produto_assinatura ??
            c.id_produto ??
            c.id_produto_servico ??
            c.produto ??
            ""
          ).trim())
          .filter((v: string) => v && v !== "0")
      )];
      const produtosMap = new Map<string, { nome: string; valor: number | null }>();
      for (let i = 0; i < productIds.length; i += CONCURRENCY) {
        const batch = productIds.slice(i, i + CONCURRENCY);
        await Promise.all(
          batch.map(async (pid) => {
            try {
              const pr = await ixcRequest(API_TOKEN, "produtos", {
                qtype: "produtos.id",
                query: pid,
                oper: "=",
                page: "1",
                rp: "1",
              });
              const pregs = Array.isArray(pr?.registros) ? pr.registros : [];
              if (pregs[0]) {
                produtosMap.set(String(pregs[0].id), {
                  nome: pregs[0].descricao ?? pregs[0].nome ?? "",
                  valor: extractPlanSnapshot(pregs[0]).valor,
                });
              }
            } catch {
              // ignore
            }
          }),
        );
      }

      // Fallback principal: tabela `vd_contrato` (venda do contrato).
      // No IXC, o plano vendido + valor mensal vivem aqui (id_vd_contrato no contrato aponta pra cá).
      // Cada venda tem itens (produtos). Buscamos a venda e seus itens (vd_contrato_itens).
      const planosByContrato = new Map<string, { nome: string; valor: number | null }>();
      const vdContratoIds: string[] = [...new Set<string>(
        records
          .map((c: any) => String(c.id_vd_contrato ?? "").trim())
          .filter((v: string) => v && v !== "0")
      )];

      const vdContratosMap = new Map<string, any>();
      for (let i = 0; i < vdContratoIds.length; i += CONCURRENCY) {
        const batch = vdContratoIds.slice(i, i + CONCURRENCY);
        await Promise.all(
          batch.map(async (vdId) => {
            try {
              const vr = await ixcRequest(API_TOKEN, "vd_contrato", {
                qtype: "vd_contrato.id",
                query: vdId,
                oper: "=",
                page: "1",
                rp: "1",
              });
              const vregs = Array.isArray(vr?.registros) ? vr.registros : [];
              if (vregs[0]) vdContratosMap.set(vdId, vregs[0]);
              if (vdId === vdContratoIds[0]) {
                console.log("[list_churn] sample vd_contrato keys:", vregs[0] ? Object.keys(vregs[0]).join(",") : "EMPTY");
                console.log("[list_churn] sample vd_contrato plan snapshot:", JSON.stringify(extractPlanSnapshot(vregs[0] ?? {})));
              }
            } catch (e) {
              console.warn("vd_contrato fetch fail", vdId, e);
            }
          }),
        );
      }

      const vdItensByVendaId = new Map<string, any[]>();
      for (let i = 0; i < vdContratoIds.length; i += CONCURRENCY) {
        const batch = vdContratoIds.slice(i, i + CONCURRENCY);
        await Promise.all(
          batch.map(async (vdId) => {
            try {
              const ir = await ixcRequest(API_TOKEN, "vd_contrato_itens", {
                qtype: "vd_contrato_itens.id_vd_contrato",
                query: vdId,
                oper: "=",
                page: "1",
                rp: "20",
              });
              const itens = Array.isArray(ir?.registros) ? ir.registros : [];
              if (itens.length) vdItensByVendaId.set(vdId, itens);
              if (vdId === vdContratoIds[0]) {
                console.log("[list_churn] sample vd_contrato_itens keys:", itens[0] ? Object.keys(itens[0]).join(",") : "EMPTY");
                console.log("[list_churn] sample item:", JSON.stringify(itens[0] ?? {}));
              }
            } catch (e) {
              console.warn("vd_contrato_itens fetch fail", vdId, e);
            }
          }),
        );
      }

      const contasByContrato = new Map<string, any[]>();
      const contractIds = records.map((c: any) => String(c.id)).filter(Boolean);
      for (let i = 0; i < contractIds.length; i += CONCURRENCY) {
        const batch = contractIds.slice(i, i + CONCURRENCY);
        await Promise.all(
          batch.map(async (contractId: string) => {
            try {
              const fr = await ixcRequest(API_TOKEN, "fn_areceber", {
                qtype: "fn_areceber.id_contrato",
                query: contractId,
                oper: "=",
                page: "1",
                rp: "6",
                sortname: "fn_areceber.data_vencimento",
                sortorder: "desc",
              });
              const fregs = Array.isArray(fr?.registros) ? fr.registros : [];
              if (fregs.length) contasByContrato.set(contractId, fregs);
              if (contractId === contractIds[0]) {
                console.log("[list_churn] sample fn_areceber keys:", fregs[0] ? Object.keys(fregs[0]).join(",") : "EMPTY");
                console.log("[list_churn] sample fn_areceber:", JSON.stringify(fregs[0] ?? {}));
              }
            } catch (e) {
              console.warn("fn_areceber fetch fail", contractId, e);
            }
          }),
        );
      }

      // Coleta produtos referenciados pelos itens
      const itemProductIds = new Set<string>();
      for (const itens of vdItensByVendaId.values()) {
        for (const it of itens) {
          const pid = String(it.id_produto ?? it.produto ?? "").trim();
          if (pid && pid !== "0") itemProductIds.add(pid);
        }
      }
      // Reaproveita produtosMap (mesma tabela `produtos`)
      const allProductIds: string[] = [...new Set([...productIds, ...itemProductIds])];
      const missingProductIds = allProductIds.filter((p) => !produtosMap.has(p));
      for (let i = 0; i < missingProductIds.length; i += CONCURRENCY) {
        const batch = missingProductIds.slice(i, i + CONCURRENCY);
        await Promise.all(
          batch.map(async (pid) => {
            try {
              const pr = await ixcRequest(API_TOKEN, "produtos", {
                qtype: "produtos.id",
                query: pid,
                oper: "=",
                page: "1",
                rp: "1",
              });
              const pregs = Array.isArray(pr?.registros) ? pr.registros : [];
              if (pregs[0]) {
                produtosMap.set(String(pregs[0].id), {
                  nome: pregs[0].descricao ?? pregs[0].nome ?? "",
                  valor: extractPlanSnapshot(pregs[0]).valor,
                });
              }
            } catch { /* ignore */ }
          }),
        );
      }

      // Mapeia cada contrato → plano principal (item de maior valor da venda, ou primeiro)
      for (const c of records) {
        const vdId = String(c.id_vd_contrato ?? "").trim();
        if (!vdId || vdId === "0") continue;
        const vendaSnapshot = extractPlanSnapshot(vdContratosMap.get(vdId) ?? {});
        const contratoSnapshot = extractPlanSnapshot(c);
        const itens = vdItensByVendaId.get(vdId);
        if (!itens || !itens.length) {
          if (vendaSnapshot.nome || vendaSnapshot.valor || contratoSnapshot.nome || contratoSnapshot.valor) {
            planosByContrato.set(String(c.id), {
              nome: vendaSnapshot.nome || contratoSnapshot.nome || "Plano",
              valor: vendaSnapshot.valor ?? contratoSnapshot.valor,
            });
          }
          continue;
        }

        // ranqueia: maior valor UNITÁRIO (mensalidade), nunca subtotal (= unitário × qtd)
        const ranked = [...itens].sort((a, b) => {
          const va = normalizeIxcMonthlyValue(parseMoney(a.valor_unitario) ?? parseMoney(a.valor)) ?? 0;
          const vb = normalizeIxcMonthlyValue(parseMoney(b.valor_unitario) ?? parseMoney(b.valor)) ?? 0;
          return vb - va;
        });
        const main = ranked[0];
        const pid = String(main.id_produto ?? main.produto ?? "").trim();
        const prod = pid ? produtosMap.get(pid) : null;
        const itemSnapshot = extractPlanSnapshot(main);

        const nome = itemSnapshot.nome
          || prod?.nome
          || vendaSnapshot.nome
          || contratoSnapshot.nome
          || (pid ? `Produto ${pid}` : "Plano");
        const valor = itemSnapshot.valor
          ?? prod?.valor
          ?? vendaSnapshot.valor
          ?? contratoSnapshot.valor
          ?? null;

        planosByContrato.set(String(c.id), { nome, valor });
      }

      // Enriquecer perfil financeiro do cliente (CRM)
      // No IXC o campo costuma ser cliente.id_cliente_perfil; algumas instalações usam id_perfil
      const PERFIL_FIELD_CANDIDATES = [
        "id_cliente_perfil",
        "cliente_perfil",
        "id_perfil",
        "id_perfil_cliente",
        "perfil",
        "perfil_id",
      ];
      const getPerfilIdFromClient = (cl: any): string => {
        for (const f of PERFIL_FIELD_CANDIDATES) {
          const v = cl?.[f];
          if (v !== undefined && v !== null && String(v).trim() !== "" && String(v).trim() !== "0") {
            return String(v).trim();
          }
        }
        return "";
      };
      const normalizeCssColor = (raw: unknown): string | null => {
        const v = String(raw ?? "").trim();
        if (!v) return null;
        if (/^#[0-9a-f]{3,8}$/i.test(v)) return v;
        if (/^[0-9a-f]{6}$/i.test(v)) return `#${v}`;
        if (/^0x[0-9a-f]{6}$/i.test(v)) return `#${v.slice(2)}`;
        if (/^(rgb|hsl)a?\(/i.test(v)) return v;
        return null;
      };
      const extractScoreProfile = (...parts: unknown[]): { nome: string; cor: string } | null => {
        const text = parts
          .filter(Boolean)
          .map((p) => String(p).replace(/<[^>]+>/g, " "))
          .join(" ")
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toUpperCase();
        const rules: Array<[string, string, string]> = [
          ["VERMELHO COM RESTRICAO", "Score vermelho com restrição", "#991B1B"],
          ["VERDE ESCURO", "Score verde escuro", "#166534"],
          ["VERDE CLARO", "Score verde claro", "#22C55E"],
          ["VERMELHO", "Score vermelho", "#DC2626"],
          ["LARANJA", "Score laranja", "#F97316"],
          ["AMARELO", "Score amarelo", "#EAB308"],
          ["AZUL", "Score azul", "#2563EB"],
          ["CINZA", "Score cinza", "#64748B"],
        ];
        for (const [needle, nome, cor] of rules) {
          if (text.includes(`SCORE ${needle}`) || text.includes(needle)) return { nome, cor };
        }
        return null;
      };
      const perfilIds = [...new Set(
        Array.from(clientsMap.values()).map(getPerfilIdFromClient).filter(Boolean)
      )];
      // DEBUG: chaves relevantes do primeiro cliente para descobrir o campo correto
      const sampleClient = Array.from(clientsMap.values())[0];
      const sampleClientKeys = sampleClient ? Object.keys(sampleClient).filter((k) => /perfil/i.test(k)) : [];
      const perfilMap = new Map<string, { nome: string; cor: string | null }>();
      // Tabelas possíveis no IXC para perfil financeiro/CRM do cliente
      const perfilTables = [
        "cliente_perfil_financeiro",
        "crm_perfil_cliente",
        "crm_cliente_perfil",
        "crm_perfil",
        "perfilcliente",
        "cliente_perfil",
        "perfil_cliente",
        "perfil",
      ];
      const perfilDebug: any = {
        perfilIds_count: perfilIds.length,
        sample_perfil_keys: sampleClientKeys,
        sample_perfil_values: sampleClient ? Object.fromEntries(sampleClientKeys.map((k) => [k, sampleClient[k]])) : {},
        fetched: 0,
        fallback_from_cancellation_text: 0,
        tried: [] as string[],
        errors: [] as string[],
      };
      for (let i = 0; i < perfilIds.length; i += CONCURRENCY) {
        const batch = perfilIds.slice(i, i + CONCURRENCY);
        await Promise.all(
          batch.map(async (pid) => {
            for (const tbl of perfilTables) {
              try {
                const pr = await ixcRequest(API_TOKEN, tbl, {
                  qtype: `${tbl}.id`,
                  query: pid,
                  oper: "=",
                  page: "1",
                  rp: "1",
                });
                const pregs = Array.isArray(pr?.registros) ? pr.registros : [];
                if (!perfilDebug.tried.includes(tbl)) {
                  perfilDebug.tried.push(`${tbl}:${pregs.length}`);
                }
                if (pregs[0]) {
                  const row = pregs[0];
                  const nome = row.nome ?? row.descricao ?? row.titulo ?? row.perfil ?? row.label ?? "";
                  const cor = normalizeCssColor(
                    row.cor_mapa ?? row.cor ?? row.cor_no_mapa ?? row.cor_perfil ?? row.cor_fundo ?? row.color ?? row.colour ?? row.hexadecimal,
                  );
                  perfilMap.set(String(row.id ?? pid), {
                    nome,
                    cor,
                  });
                  perfilDebug.fetched++;
                  if (!perfilDebug.sample_perfil_row) {
                    perfilDebug.sample_perfil_row = {
                      table: tbl,
                      keys: Object.keys(row),
                      sample: row,
                    };
                  }
                  break;
                }
              } catch (e) {
                if (perfilDebug.errors.length < 5) perfilDebug.errors.push(`${tbl}: ${(e as Error).message.slice(0, 100)}`);
              }
            }
          }),
        );
      }

      // Enriquecer motivos de cancelamento (IDs → descrição via tabela motivo_cancela)
      const motivoIds: string[] = [...new Set<string>(
        records.map((c: any) => String(c.motivo_cancelamento ?? "").trim()).filter((v: string) => v && v !== "0")
      )];
      const motivosMap = new Map<string, { descricao: string; finalidade: string }>();
      for (let i = 0; i < motivoIds.length; i += CONCURRENCY) {
        const batch = motivoIds.slice(i, i + CONCURRENCY);
        await Promise.all(
          batch.map(async (mid) => {
            try {
              const mr = await ixcRequest(API_TOKEN, "motivo_cancela", {
                qtype: "motivo_cancela.id",
                query: mid,
                oper: "=",
                page: "1",
                rp: "1",
              });
              const mregs = Array.isArray(mr?.registros) ? mr.registros : [];
              if (mregs[0]) {
                motivosMap.set(String(mregs[0].id), {
                  descricao: mregs[0].motivo ?? mregs[0].descricao ?? mregs[0].nome ?? "",
                  finalidade: mregs[0].finalidade ?? "",
                });
              }
            } catch {
              // ignore
            }
          }),
        );
      }

      // Mapeia + filtra inadimplência (lado servidor, pois finalidade vem da tabela motivo_cancelamento)
      // Blacklist: clientes que pediram para não serem mais abordados (óbito, jurídico, etc.)
      const blacklist = await loadBlacklist(admin);

      const churn = records
        .map((c: any) => {
          const client = clientsMap.get(String(c.id_cliente)) ?? {};
          const cancelDate = c.data_cancelamento ?? null;
          const activDate = c.data_ativacao ?? null;
          let tenureDays: number | null = null;
          if (cancelDate && activDate) {
            const a = new Date(activDate).getTime();
            const cdt = new Date(cancelDate).getTime();
            if (!isNaN(a) && !isNaN(cdt)) {
              tenureDays = Math.round((cdt - a) / 86400000);
            }
          }
          // Resolve a descrição digitada no cancelamento.
          // Não usamos c.obs como prioridade porque esse campo é observação geral do contrato
          // e pode trazer textos antigos como "desbloqueio de confiança".
          const motivoId = String(c.motivo_cancelamento ?? "").trim();
          const motivoInfo = motivosMap.get(motivoId);
          const motivoDescricao = motivoInfo?.descricao ?? null;
          const finalidadeMotivo = motivoInfo?.finalidade ?? "";
          const descricaoCancelamento = (c.obs_cancelamento && String(c.obs_cancelamento).trim())
            ? String(c.obs_cancelamento).trim()
            : null;
          // Fallback: a 1ª linha de obs_cancelamento normalmente é o título do motivo
          // (ex.: "INSATISFAÇÃO - QUALIDADE DE SERVIÇO"). Usado quando o IXC não expõe
          // a tabela motivo_cancela via API e cairia em "Motivo #N".
          const motivoFromObs = (() => {
            if (!descricaoCancelamento) return null;
            const firstLine = descricaoCancelamento.split(/\r?\n/)[0]?.trim() ?? "";
            if (!firstLine) return null;
            // ignora linhas longas demais (provável texto solto e não título)
            if (firstLine.length > 80) return null;
            // Title Case suave
            return firstLine
              .toLowerCase()
              .replace(/(^|\s|-|\/)([a-zà-ú])/g, (_, p1, p2) => p1 + p2.toUpperCase());
          })();

          // Heurística + finalidade oficial: 'I' = inadimplência
          const motivoTxt = `${motivoDescricao ?? ""} ${c.obs ?? ""}`.toLowerCase();
          const isInad = finalidadeMotivo === "I" || /inadimpl|atras|d[eé]bito|n[aã]o\s*pag/i.test(motivoTxt);
          const phone = (client.telefone_celular || client.fone || c.telefone_celular || c.fone || "").toString().trim();
          const productId = String(
            c.id_produto_assinatura ?? c.id_produto ?? c.id_produto_servico ?? c.produto ?? ""
          ).trim();
          const produtoInfo = productId ? produtosMap.get(productId) : null;
          const radInfo = planosByContrato.get(String(c.id)) ?? null;
          const contratoSnapshot = extractPlanSnapshot(c);
          const contas = contasByContrato.get(String(c.id)) ?? [];
          const contaPlano = contas.find((f: any) => looksLikeInternetPlan(
            `${f.obs ?? ""} ${f.historico ?? ""} ${f.documento ?? ""} ${f.descricao ?? ""}`,
          )) ?? contas[0] ?? null;
          const contaSnapshot = extractPlanSnapshot(contaPlano ?? {});
          const contaMonthlyValue = extractReceivableMonthlyValue(contaPlano ?? {});
          const planName = pickPlanName([
            produtoInfo?.nome,
            radInfo?.nome,
            contratoSnapshot.nome,
            contaSnapshot.nome,
          ]);
          const planValue = pickMonthlyValue([
            contaMonthlyValue,
            contratoSnapshot.valor,
            produtoInfo?.valor,
            radInfo?.valor,
          ], contaMonthlyValue);
          const perfilId = getPerfilIdFromClient(client);
          const perfilInfo = perfilId ? perfilMap.get(perfilId) : null;
          const scoreProfile = !perfilInfo?.cor ? extractScoreProfile(c.obs_cancelamento, motivoDescricao, c.obs) : null;
          if (scoreProfile) perfilDebug.fallback_from_cancellation_text++;
          return {
            contract_id: String(c.id),
            client_id: String(c.id_cliente),
            client_name: client.razao ?? client.fantasia ?? c.razao ?? "—",
            phone,
            city: (() => {
              const cidadeId = client.cidade ?? client.id_cidade ?? c.cidade ?? c.id_cidade;
              if (!cidadeId) return "";
              const nome = churnCidadeMap.get(String(cidadeId));
              return nome || String(cidadeId);
            })(),
            old_plan: planName,
            old_value: normalizeIxcMonthlyValue(planValue),
            activation_date: activDate,
            cancellation_date: cancelDate,
            tenure_days: tenureDays,
            cancellation_reason: motivoDescricao ?? motivoFromObs ?? (motivoId ? `Motivo #${motivoId}` : null),
            cancellation_description: descricaoCancelamento,
            cancellation_notes: (c.obs && String(c.obs).trim()) ? String(c.obs).trim() : null,
            cancellation_category: isInad ? "I" : (finalidadeMotivo || "A"),
            profile_name: perfilInfo?.nome || scoreProfile?.nome || null,
            profile_color: perfilInfo?.cor || scoreProfile?.cor || null,
            _is_inadimplencia: isInad,
            _has_phone: phone.length >= 8,
          };
        })
        .filter((x: any) => {
          if (excludeInad && x._is_inadimplencia) return false;
          if (returnedClients.has(x.client_id)) return false; // já voltou para a base
          if (blacklist.has({ phone: x.phone, clientId: x.client_id, contractId: x.contract_id })) return false; // blacklist
          // NÃO descartamos mais quem está sem telefone — mostramos como "sem contato"
          // para o admin saber que o cancelado existe mas precisa de outro canal.
          return true;
        })
        .map((x: any) => {
          const { _is_inadimplencia, ...rest } = x;
          return rest;
        });

      // DEBUG: agrupa motivos por descrição (já após filtro de inadimplência/retorno-à-base)
      // para conferir se o que chega ao frontend bate com o dropdown.
      const motivoCounts = new Map<string, number>();
      let semMotivo = 0;
      let motivoFallback = 0; // "Motivo #N" — IXC não retornou descrição
      churn.forEach((x: any) => {
        const r = (x.cancellation_reason ?? "").toString();
        if (!r) { semMotivo++; return; }
        if (/^Motivo #\d+$/.test(r)) motivoFallback++;
        motivoCounts.set(r, (motivoCounts.get(r) ?? 0) + 1);
      });
      const motivoSummary = Array.from(motivoCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([reason, count]) => ({ reason, count }));
      console.log(
        `[list_churn] motivos distintos=${motivoSummary.length} sem_motivo=${semMotivo} fallback_motivo_n=${motivoFallback}`,
      );
      console.log(`[list_churn] motivo_breakdown:`, JSON.stringify(motivoSummary));

      await logCall(admin, "list_churn", true, {
        from: fromDate,
        to: toDate,
        raw_count: records.length,
        filtered_count: churn.length,
        with_phone: churn.filter((x: any) => x._has_phone !== false && x.phone).length,
        enrich_errors: enrichErrors,
        exclude_inadimplencia: excludeInad,
        returned_to_base_excluded: returnedClients.size,
        perfil_debug: perfilDebug,
        motivo_summary: motivoSummary,
        motivo_sem_descricao: semMotivo,
        motivo_fallback_n: motivoFallback,
      });

      return new Response(
        JSON.stringify({
          ok: true,
          churn,
          total,
          fetched: records.length,
          returned_to_base_excluded: returnedClients.size,
          filters: { date_from: fromDate, date_to: toDate, exclude_inadimplencia: excludeInad },
          debug: {
            motivo_summary: motivoSummary,
            motivo_sem_descricao: semMotivo,
            motivo_fallback_n: motivoFallback,
          },
        }),
        {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    // ---------------- COUNT INSTALACOES DIA ----------------
    // Conta contratos com data_ativacao = hoje (mesma fonte do card
    // "Instalações do dia" do Comercial), porém de forma leve para não
    // estourar o limite de CPU do edge function.
    if (action === "count_instalacoes_dia") {
      const today =
        body.date_from ??
        new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
      const grid = JSON.stringify([
        { TB: "cliente_contrato.data_ativacao", OP: ">=", P: today },
        { TB: "cliente_contrato.data_ativacao", OP: "<=", P: today },
      ]);
      const r = await ixcRequest(API_TOKEN, "cliente_contrato", {
        qtype: "cliente_contrato.data_ativacao",
        query: today,
        oper: "=",
        grid_param: grid,
        page: "1",
        rp: "5000",
        sortname: "cliente_contrato.data_ativacao",
        sortorder: "desc",
      });
      const total = Number(r?.total ?? 0);
      const registros = Array.isArray(r?.registros) ? r.registros : [];
      const client_ids = [
        ...new Set(
          registros
            .map((c: any) => String(c.id_cliente ?? c.cliente_id ?? "").trim())
            .filter(Boolean),
        ),
      ];

      const fetchOne = async (endpoint: string, idField: string, id: string) => {
        try {
          const item = await ixcRequest(API_TOKEN, endpoint, {
            qtype: idField,
            query: id,
            oper: "=",
            page: "1",
            rp: "1",
          });
          return item?.registros?.[0] ?? null;
        } catch (_) {
          return null;
        }
      };

      const clientesMap: Record<string, any> = {};
      await Promise.all(client_ids.map(async (id) => {
        const c = await fetchOne("cliente", "cliente.id", id);
        if (c) clientesMap[String(c.id ?? id)] = c;
      }));

      const cidadeIds = [
        ...new Set(
          Object.values(clientesMap)
            .map((c: any) => c.cidade ?? c.id_cidade)
            .filter(Boolean)
            .map(String),
        ),
      ];
      const cidadeMap: Record<string, string> = {};
      await Promise.all(cidadeIds.map(async (id) => {
        const c = await fetchOne("cidade", "cidade.id", id);
        if (c) cidadeMap[String(c.id ?? id)] = c.nome ?? c.cidade ?? "";
      }));

      // Busca técnico real da OS de instalação (su_oss_chamado).
      // NÃO usar id_vendedor_ativ/id_responsavel do contrato — esses são campos
      // comerciais (vendedor) e acabam mostrando, p.ex., "Édson Fernando" no lugar
      // do técnico que executou a instalação.
      const contratoIds = registros
        .map((c: any) => String(c.id_contrato ?? c.id ?? "").trim())
        .filter(Boolean);
      const clientToActivation = new Map<string, string>();
      const contractToClient = new Map<string, string>();
      for (const c of registros) {
        const contratoId = String(c.id_contrato ?? c.id ?? "").trim();
        const clientId = String(c.id_cliente ?? c.cliente_id ?? "").trim();
        const activationDate = String(c.data_ativacao ?? today).slice(0, 10);
        if (contratoId && clientId) contractToClient.set(contratoId, clientId);
        if (clientId) clientToActivation.set(clientId, activationDate);
      }
      const tecnicoPorContrato: Record<string, { id: string | null; name: string | null }> = {};
      const tecnicoIdsToFetch = new Set<string>();
      const osPorContrato: Record<string, any> = {};
      const osPorClienteData: Record<string, any> = {};
      const INSTALL_ASSUNTO_IDS = new Set(["7", "27", "32", "65", "83"]);
      const pickTec = (o: any) =>
        o?.id_responsavel_tecnico ?? o?.id_responsavel ?? o?.id_funcionario ?? o?.id_tecnico ?? null;
      const hasDate = (o: any, ymd: string | null | undefined) => {
        if (!ymd) return false;
        return [
          o?.data_fechamento,
          o?.data_final,
          o?.data_hora_final,
          o?.data_hora_final_agendamento,
          o?.data_agenda,
          o?.data_abertura,
          o?.ultima_atualizacao,
        ].some((v) => String(v ?? "").slice(0, 10) === ymd);
      };
      const pickOs = (list: any[], activationDate?: string | null) => {
        const installs = list.filter((o) => INSTALL_ASSUNTO_IDS.has(String(o.id_assunto)));
        const candidates = installs.length ? installs : list;
        return candidates.find((o) => String(o.status ?? "").toUpperCase() === "F" && pickTec(o) && hasDate(o, activationDate)) ??
          candidates.find((o) => pickTec(o) && hasDate(o, activationDate)) ??
          candidates.find((o) => String(o.status ?? "").toUpperCase() === "F" && hasDate(o, activationDate)) ??
          candidates.find((o) => String(o.status ?? "").toUpperCase() === "F" && pickTec(o)) ??
          candidates.find((o) => pickTec(o)) ??
          candidates.find((o) => String(o.status ?? "").toUpperCase() === "F") ??
          candidates[0] ??
          null;
      };
      await Promise.all(Array.from(new Set(clientToActivation.values())).map(async (activationDate) => {
        try {
          const r = await ixcRequest(API_TOKEN, "su_oss_chamado", {
            qtype: "data_agenda",
            query: "",
            sortname: "su_oss_chamado.data_agenda",
            sortorder: "asc",
            page: "1",
            rp: "5000",
            grid_param: JSON.stringify([
              { TB: "su_oss_chamado.data_agenda", OP: ">=", P: `${activationDate} 00:00:00` },
              { TB: "su_oss_chamado.data_agenda", OP: "<=", P: `${activationDate} 23:59:59` },
            ]),
          });
          const list: any[] = Array.isArray(r?.registros) ? r.registros : [];
          const installs = list.filter((o) =>
            INSTALL_ASSUNTO_IDS.has(String(o.id_assunto)) &&
            String(o.status ?? "").toUpperCase() !== "C" &&
            clientToActivation.get(String(o.id_cliente ?? "")) === activationDate
          );
          const grouped = new Map<string, any[]>();
          for (const os of installs) {
            const key = `${String(os.id_cliente ?? "")}:${activationDate}`;
            grouped.set(key, [...(grouped.get(key) ?? []), os]);
          }
          for (const [key, rows] of grouped) {
            const chosen = pickOs(rows, activationDate);
            if (!chosen) continue;
            osPorClienteData[key] = chosen;
            const tid = pickTec(chosen);
            if (tid) tecnicoIdsToFetch.add(String(tid));
          }
        } catch (_) { /* ignore */ }
      }));
      await Promise.all(contratoIds.map(async (cid) => {
        try {
          const r = await ixcRequest(API_TOKEN, "su_oss_chamado", {
            qtype: "su_oss_chamado.id_contrato",
            query: cid,
            oper: "=",
            page: "1",
            rp: "20",
            sortname: "su_oss_chamado.id",
            sortorder: "desc",
          });
          const list: any[] = Array.isArray(r?.registros) ? r.registros : [];
          const clientId = contractToClient.get(cid);
          const activationDate = clientId ? clientToActivation.get(clientId) : null;
          let chosen = pickOs(list, activationDate);
          // Algumas bases IXC não vinculam a OS finalizada pelo id_contrato; nesses
          // casos, busca pela combinação cliente + data de ativação para trazer o
          // técnico real também nas finalizadas sintéticas do dia.
          if (!chosen || !pickTec(chosen)) {
            if (clientId && activationDate) {
              const byClient = await ixcRequest(API_TOKEN, "su_oss_chamado", {
                qtype: "su_oss_chamado.id_cliente",
                query: clientId,
                oper: "=",
                page: "1",
                rp: "100",
                sortname: "su_oss_chamado.id",
                sortorder: "desc",
              });
              const clientList: any[] = Array.isArray(byClient?.registros) ? byClient.registros : [];
              chosen = pickOs(clientList, activationDate) ?? chosen;
            }
          }
          if (!chosen) return;
          osPorContrato[cid] = chosen;
          const tid = pickTec(chosen);
          if (tid) tecnicoIdsToFetch.add(String(tid));
        } catch (_) { /* ignore */ }
      }));
      const tecnicoMap: Record<string, string> = {};
      await Promise.all(Array.from(tecnicoIdsToFetch).map(async (id) => {
        const f = await fetchOne("funcionarios", "funcionarios.id", id);
        if (f) tecnicoMap[String(f.id ?? id)] = f.funcionario ?? f.nome ?? "";
      }));
      for (const cid of contratoIds) {
        const clientId = contractToClient.get(cid);
        const activationDate = clientId ? clientToActivation.get(clientId) : null;
        const byClientDate = clientId && activationDate ? osPorClienteData[`${clientId}:${activationDate}`] : null;
        const os = pickTec(osPorContrato[cid]) ? osPorContrato[cid] : (byClientDate ?? osPorContrato[cid]);
        const tid = pickTec(os);
        tecnicoPorContrato[cid] = {
          id: tid ? String(tid) : null,
          name: tid ? (tecnicoMap[String(tid)] ?? null) : null,
        };
      }

      const onlyDigits = (s: any) => String(s ?? "").replace(/\D+/g, "");
      const instalacoes = registros.map((c: any) => {
        const clientId = String(c.id_cliente ?? c.cliente_id ?? "").trim();
        const cli = clientesMap[clientId] ?? {};
        const cidadeId = cli.cidade ?? cli.id_cidade;
        const contratoId = String(c.id_contrato ?? c.id ?? `${clientId}-${today}`).trim();
        const tec = tecnicoPorContrato[contratoId] ?? { id: null, name: null };
          const byClientDate = clientId ? osPorClienteData[`${clientId}:${String(c.data_ativacao ?? today).slice(0, 10)}`] : null;
          const os = pickTec(osPorContrato[contratoId]) ? osPorContrato[contratoId] : (byClientDate ?? osPorContrato[contratoId]);
          const finishedAt = os?.data_fechamento ?? os?.data_final ?? os?.data_hora_final ?? os?.data_hora_finalizacao ?? os?.data_finalizacao ?? os?.data_hora_final_agendamento ?? String(c.data_ativacao ?? today).slice(0, 10);
        return {
          id: `ativacao-${contratoId}`,
          os_id: contratoId,
          client_id: clientId,
          client_name: cli.razao ?? cli.nome ?? cli.fantasia ?? c.razao ?? c.cliente ?? `Cliente #${clientId}`,
          phone: onlyDigits(cli.telefone_celular) || onlyDigits(cli.whatsapp) || onlyDigits(cli.telefone_primario) || onlyDigits(cli.fone),
          city: cidadeId ? (cidadeMap[String(cidadeId)] ?? "") : "",
          scheduled_at: `${String(c.data_ativacao ?? today).slice(0, 10)}T12:00:00`,
          tecnico_name: tec.name,
          tecnico_id: tec.id,
          status_contato: "finalizada",
          status_ixc: "F",
          whatsapp_sent_at: null,
          whatsapp_message: null,
          confirmed_at: String(c.data_ativacao ?? today).slice(0, 10),
          reschedule_reason: null,
            updated_at: finishedAt,
            data_finalizacao: finishedAt,
            hora_fim: String(finishedAt ?? "").match(/[T\s](\d{1,2}:\d{2}(?::\d{2})?)/)?.[1] ?? null,
            // Período NUNCA é derivado de hora aqui. A fonte oficial é
            // o "Melhor horário agendamento" da OS no IXC, mapeado em
            // list_os_instalacao e persistido em installation_contacts.
            // Retornar null aqui faz o merge no frontend preservar o
            // periodo já salvo no banco (ex.: "Qualquer" → barra "Livre").
            periodo: null,
        };
      });
      return new Response(
        JSON.stringify({
          ok: true,
          count: Number.isFinite(total) ? total : 0,
          date: today,
          client_ids,
          instalacoes,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    throw new Error(`action desconhecida: ${action}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("ixc-query error:", msg);
    await logCall(admin, "error", false, { message: msg });
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
