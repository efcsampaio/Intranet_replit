// k2cob-hourly-summary
// Substitui os pushes individuais de "cliente pediu PIX" e "Boleto pago".
// Agrega o que aconteceu na última hora e envia um único resumo ao grupo
// (Edson, Danilo, Cleyton) via Evolution API. Se Evolution falhar para
// algum número, faz fallback via Meta Cloud.
// Agendamento via pg_cron: minuto 0, das 12h às 23h UTC (= 9h às 20h BRT),
// segunda a sábado.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { resolveEvolutionInstance, sendEvolutionText } from "../_shared/evolution.ts";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// Mesmos destinos do antigo fallback Meta em notify-admins-push.ts
const GROUP_PHONES = [
  "5511981969605", // Edson
  "5511953571064", // Danilo
  "5511992497924", // Cleyton
];

function fmtBRT(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("pt-BR", {
      timeZone: "America/Sao_Paulo",
      hour: "2-digit", minute: "2-digit",
    });
  } catch { return "—"; }
}

function nowBRTLabel(): string {
  return new Date().toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  });
}

async function sendToPhone(phone: string, text: string): Promise<{ phone: string; via: string; ok: boolean; error?: string }> {
  const url = Deno.env.get("EVOLUTION_API_URL") || "";
  const apiKey = Deno.env.get("EVOLUTION_API_KEY") || "";
  const hint = Deno.env.get("EVOLUTION_INSTANCE") || "";

  if (url && apiKey) {
    try {
      const { instance } = await resolveEvolutionInstance({ url, apiKey, hint });
      const r = await sendEvolutionText({ url, apiKey, instance, phone, text });
      if (r.ok) return { phone, via: "evolution", ok: true };
      console.warn("[hourly-summary] evolution !ok", phone, r.status, JSON.stringify(r.response).slice(0, 200));
    } catch (e) {
      console.warn("[hourly-summary] evolution throw", phone, e instanceof Error ? e.message : String(e));
    }
  }

  // Fallback Meta Cloud
  const creds = getCloudCredentials();
  if (!creds) return { phone, via: "none", ok: false, error: "no meta creds" };
  const r = await sendText({ creds, phone, text });
  return { phone, via: "meta", ok: r.ok, error: r.ok ? undefined : (r.error ?? `status ${r.status}`) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    const dryRun = !!(body as any)?.dry_run;
    const windowMinutes = Number((body as any)?.window_minutes) || 60;

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const nowIso = new Date().toISOString();
    const sinceIso = new Date(Date.now() - windowMinutes * 60_000).toISOString();

    // Solicitações de PIX (mensagem enviada ao cliente) na última hora
    const { data: pixRows } = await admin
      .from("k2cob_conversations")
      .select("id, client_name, phone, ixc_contract_id, pix_sent_at, status, origem")
      .gte("pix_sent_at", sinceIso)
      .lte("pix_sent_at", nowIso)
      .order("pix_sent_at", { ascending: true });

    // Pagamentos confirmados na última hora
    const { data: paidRows } = await admin
      .from("k2cob_conversations")
      .select("id, client_name, phone, ixc_contract_id, payment_confirmed_at")
      .gte("payment_confirmed_at", sinceIso)
      .lte("payment_confirmed_at", nowIso)
      .order("payment_confirmed_at", { ascending: true });

    const pixList = pixRows ?? [];
    const paidList = paidRows ?? [];

    const linhas: string[] = [];
    linhas.push(`📊 *K2Cob — Resumo da hora* (${nowBRTLabel()})`);
    linhas.push(``);
    linhas.push(`💸 PIX enviados na última hora: *${pixList.length}*`);
    if (pixList.length) {
      const sample = pixList.slice(0, 15);
      for (const r of sample) {
        linhas.push(`   • ${fmtBRT((r as any).pix_sent_at)} · ${(r as any).client_name || (r as any).phone || "—"} · contrato ${(r as any).ixc_contract_id ?? "—"}`);
      }
      if (pixList.length > sample.length) linhas.push(`   …+${pixList.length - sample.length} cliente(s)`);
    }
    linhas.push(``);
    linhas.push(`✅ Pagamentos confirmados na última hora: *${paidList.length}*`);
    if (paidList.length) {
      const sample = paidList.slice(0, 15);
      for (const r of sample) {
        linhas.push(`   • ${fmtBRT((r as any).payment_confirmed_at)} · ${(r as any).client_name || (r as any).phone || "—"} · contrato ${(r as any).ixc_contract_id ?? "—"}`);
      }
      if (paidList.length > sample.length) linhas.push(`   …+${paidList.length - sample.length} cliente(s)`);
    }

    const texto = linhas.join("\n");

    // Se nada aconteceu, não envia (evita ruído nas horas vazias).
    if (pixList.length === 0 && paidList.length === 0) {
      return new Response(JSON.stringify({ ok: true, skipped: true, reason: "no events" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (dryRun) {
      return new Response(JSON.stringify({ ok: true, dry_run: true, texto, pix: pixList.length, paid: paidList.length }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results = await Promise.all(GROUP_PHONES.map((p) => sendToPhone(p, texto)));

    return new Response(JSON.stringify({
      ok: true,
      window_minutes: windowMinutes,
      pix: pixList.length,
      paid: paidList.length,
      results,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("[k2cob-hourly-summary] error", e);
    return new Response(JSON.stringify({ error: String((e as any)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
