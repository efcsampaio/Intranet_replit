// Agenda os disparos da 1ª mensagem da Elis (win-back) com intervalo configurável (padrão 2min)
// para evitar bloqueio do número. O envio efetivo é feito por `churn-campaign-drain` (cron).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { isWithinBusinessHours, nextBusinessOpening } from "../_shared/business-hours.ts";
import { loadBlacklist } from "../_shared/blacklist.ts";

const MAX_PER_DAY = 10000;

// Avança o timestamp para um slot válido: dentro do horário comercial e
// respeitando o limite de MAX_PER_DAY agendamentos por dia (chave = YYYY-MM-DD em SP).
function dayKeySP(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).format(d);
}
function nextValidSlot(ts: number, perDay: Map<string, number>): number {
  let cursor = new Date(ts);
  for (let i = 0; i < 60; i++) {
    if (!isWithinBusinessHours(cursor)) {
      cursor = nextBusinessOpening(cursor);
      continue;
    }
    const key = dayKeySP(cursor);
    const count = perDay.get(key) ?? 0;
    if (count >= MAX_PER_DAY) {
      // pula para o próximo dia útil às 9h
      const tomorrow = new Date(cursor.getTime() + 24 * 60 * 60 * 1000);
      cursor = nextBusinessOpening(tomorrow);
      continue;
    }
    perDay.set(key, count + 1);
    return cursor.getTime();
  }
  return cursor.getTime();
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

interface ChurnItem {
  contract_id: string;
  client_id: string;
  client_name: string;
  phone: string;
  city?: string;
  old_plan?: string | null;
  old_value?: number | null;
  activation_date?: string | null;
  cancellation_date: string;
  tenure_days?: number | null;
  cancellation_reason?: string | null;
  cancellation_category?: string | null;
  pain_points_override?: any;
}

interface Body {
  items: ChurnItem[];
  message_template?: string; // override opcional
  campaign_label?: string;
  interval_seconds?: number; // legado: intervalo entre cada cliente; default 120s
  batch_size?: number; // novo: quantas mensagens por lote (default 1)
  interval_minutes?: number; // novo: minutos entre cada lote
}

const DEFAULT_TEMPLATE =
  `Oi {nome}! 👋 Aqui é a Elis, da K2 Network.\n\n` +
  `Vi que você esteve com a gente até {mes_cancelamento}{plano_clausula}. ` +
  `Estamos fazendo uma pesquisa rápida com quem deixou nossa base — me ajuda com ` +
  `2 perguntinhas? Prometo ser breve 🙏\n\n` +
  `Como está sendo sua experiência com o provedor atual?`;

// Detecta nomes de plano "lixo" (status financeiro, não um plano real)
function isJunkPlanName(value: string | null | undefined): boolean {
  if (!value) return true;
  const t = value.trim().toLowerCase();
  if (!t) return true;
  if (/^(cancel|baixa|estorno|multa|taxa|juros|desconto|acordo|renegoc|inadimpl|suspens|bloque|reativ|adesao|ades[aã]o|instala[cç][aã]o|migra[cç][aã]o|anterior)/i.test(t)) return true;
  if (t.length < 4) return true;
  return false;
}

function looksLikeInternetPlan(value: string | null | undefined): boolean {
  if (!value) return false;
  return /(fibra|internet|plano|mega|giga|mbps|\b\d+\s*(m|mb|mega|g)\b)/i.test(value);
}

function safePlanName(value: string | null | undefined): string | null {
  if (!value) return null;
  const t = value.trim();
  if (isJunkPlanName(t)) return null;
  if (!looksLikeInternetPlan(t)) return null;
  return t;
}

function sanitizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("55")) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

function firstName(full?: string): string {
  if (!full) return "";
  return full.trim().split(/\s+/)[0];
}

function monthName(dateIso?: string | null): string {
  if (!dateIso) return "";
  const d = new Date(dateIso);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
}

function normalizeIxcMonthlyValue(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number"
    ? value
    : Number(String(value).replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3}(\D|$))/g, "").replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Number((n >= 1000 ? n / 100 : n).toFixed(2));
}

function renderTemplate(tpl: string, vars: Record<string, string>): string {
  return tpl.replace(/\{(\w+)\}/g, (_m, k) => vars[k] ?? "");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY");

    if (!SUPABASE_URL || !SERVICE_ROLE || !SUPABASE_ANON_KEY) {
      console.error("churn-campaign-launch missing env:", {
        hasUrl: Boolean(SUPABASE_URL),
        hasServiceRole: Boolean(SERVICE_ROLE),
        hasAnonKey: Boolean(SUPABASE_ANON_KEY),
      });
      return new Response(JSON.stringify({ ok: false, error: "Configuração do servidor incompleta" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Auth: pega user logado para selected_by
    const authHeader = req.headers.get("Authorization") ?? "";
    const adminClient = createClient(SUPABASE_URL, SERVICE_ROLE);

    let selectedBy: string | null = null;
    if (authHeader) {
      const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: { user } } = await userClient.auth.getUser();
      selectedBy = user?.id ?? null;
    }

    const body = (await req.json()) as Body;
    if (!Array.isArray(body.items) || body.items.length === 0) {
      return new Response(JSON.stringify({ error: "items vazio" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    // Defaults: 20 mensagens por minuto (batch_size=20, interval_minutes=1)
    const DEFAULT_BATCH_SIZE = 20;
    const DEFAULT_INTERVAL_MINUTES = 1;

    const hasIntervalSeconds = body.interval_seconds !== undefined && body.interval_seconds !== null;
    const hasIntervalMinutes = body.interval_minutes !== undefined && body.interval_minutes !== null;
    const hasBatchSize = body.batch_size !== undefined && body.batch_size !== null;

    let batchSize: number;
    let intervalSec: number;

    if (hasIntervalSeconds) {
      // Prioridade 1: modo legado linear (1 cliente a cada interval_seconds)
      batchSize = hasBatchSize ? Math.max(1, Math.min(Number(body.batch_size), 100)) : 1;
      intervalSec = Math.max(30, Math.min(Number(body.interval_seconds), 43200));
    } else if (hasIntervalMinutes || hasBatchSize) {
      // Prioridade 2: payload customizado parcial — completa com defaults
      batchSize = hasBatchSize
        ? Math.max(1, Math.min(Number(body.batch_size), 100))
        : DEFAULT_BATCH_SIZE;
      const im = hasIntervalMinutes
        ? Math.max(1, Math.min(Number(body.interval_minutes), 720))
        : DEFAULT_INTERVAL_MINUTES;
      intervalSec = im * 60;
    } else {
      // Prioridade 3: default — 20 por minuto
      batchSize = DEFAULT_BATCH_SIZE;
      intervalSec = DEFAULT_INTERVAL_MINUTES * 60;
    }
    const campaignLabel = (body.campaign_label ?? "").slice(0, 80) || null;

    // Para evitar empilhar com a fila já existente, calcula o "próximo slot" disponível.
    // Pega o maior scheduled_send_at futuro ainda não enviado.
    const { data: lastQueued } = await adminClient
      .from("churn_campaigns")
      .select("scheduled_send_at")
      .is("sent_at", null)
      .not("scheduled_send_at", "is", null)
      .order("scheduled_send_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    // Conta quantos já estão agendados por dia (SP) para respeitar MAX_PER_DAY
    const perDay = new Map<string, number>();
    const { data: pendingRows } = await adminClient
      .from("churn_campaigns")
      .select("scheduled_send_at")
      .is("sent_at", null)
      .not("scheduled_send_at", "is", null);
    for (const r of pendingRows ?? []) {
      const ts = (r as any).scheduled_send_at;
      if (!ts) continue;
      const k = dayKeySP(new Date(ts));
      perDay.set(k, (perDay.get(k) ?? 0) + 1);
    }

    const now = Date.now();
    const lastTs = lastQueued?.scheduled_send_at ? new Date(lastQueued.scheduled_send_at).getTime() : 0;
    let cursorTs = Math.max(now, lastTs > 0 ? lastTs + intervalSec * 1000 : now);

    const results: any[] = [];
    const campaignIds: string[] = [];
    let inBatchCount = 0;

    // Blacklist: clientes que não devem mais ser abordados (óbito, pedido jurídico, etc.)
    const blacklist = await loadBlacklist(adminClient);
    let blacklistedSkipped = 0;

    for (const item of body.items) {
      const phone = sanitizePhone(item.phone);
      if (!phone) {
        results.push({ contract_id: item.contract_id, ok: false, error: "phone vazio" });
        continue;
      }

      if (blacklist.has({ phone, clientId: item.client_id, contractId: item.contract_id })) {
        blacklistedSkipped++;
        results.push({ contract_id: item.contract_id, ok: false, skipped: "blacklist" });
        continue;
      }

      // Garante slot dentro do horário comercial e respeita o cap diário
      cursorTs = nextValidSlot(cursorTs, perDay);
      const scheduledAt = new Date(cursorTs).toISOString();

      const { data: upserted, error: campErr } = await adminClient
        .from("churn_campaigns")
        .upsert({
          ixc_contract_id: item.contract_id,
          ixc_client_id: item.client_id,
          client_name: item.client_name,
          phone,
          city: item.city ?? null,
          old_plan_name: item.old_plan ?? null,
          old_plan_value: normalizeIxcMonthlyValue(item.old_value),
          activation_date: item.activation_date ?? null,
          cancellation_date: item.cancellation_date,
          tenure_days: item.tenure_days ?? null,
          cancellation_reason: item.cancellation_reason ?? null,
          cancellation_category: item.cancellation_category ?? null,
          detected_pain_points: item.pain_points_override ?? null,
          status: "scheduled",
          scheduled_send_at: scheduledAt,
          campaign_label: campaignLabel,
          campaign_lifecycle: "ativa",
          selected_by: selectedBy,
        }, { onConflict: "ixc_contract_id" })
        .select("id")
        .single();

      if (campErr) {
        results.push({ contract_id: item.contract_id, ok: false, error: `camp: ${campErr.message}` });
        continue;
      }

      if (upserted?.id) campaignIds.push(upserted.id);

      results.push({
        contract_id: item.contract_id,
        ok: true,
        scheduled: true,
        scheduled_send_at: scheduledAt,
        campaign_id: upserted?.id ?? null,
      });

      inBatchCount++;
      // Quando completa o lote, avança o cursor pelo intervalo configurado
      if (inBatchCount >= batchSize) {
        cursorTs += intervalSec * 1000;
        inBatchCount = 0;
      }
    }

    // Dispara o drain imediatamente para enviar o 1º item agendado para "agora"
    try {
      await fetch(`${SUPABASE_URL}/functions/v1/churn-campaign-drain`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${SERVICE_ROLE}`, apikey: SERVICE_ROLE },
        body: JSON.stringify({ limit: batchSize, message_template: body.message_template }),
      });
    } catch (e) {
      console.warn("drain kickoff failed:", e);
    }

    const okCount = results.filter((r) => r.ok).length;
    return new Response(
      JSON.stringify({
        ok: true,
        total: results.length,
        success: okCount, // mantém compat: nº de agendados com sucesso
        scheduled: okCount,
        failed: results.length - okCount,
        blacklisted_skipped: blacklistedSkipped,
        interval_seconds: intervalSec,
        campaign_ids: campaignIds,
        results,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("churn-campaign-launch error:", msg);
    return new Response(JSON.stringify({ ok: false, error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
