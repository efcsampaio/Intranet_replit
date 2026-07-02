// k2cob-unlock-report: envia a cada 30 min um resumo dos desbloqueios executados
// pela Isabela (K2Cob). Destinatários alinhados ao relatório de renovação:
// Edson, Cleyton, Danilo e Janiel — via Meta Cloud API.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const DESTINATARIOS_DEFAULT = [
  { nome: "Edson",   phone: "5511981969605" },
  { nome: "Cleyton", phone: "5511992497924" },
  { nome: "Danilo",  phone: "5511953571064" },
  { nome: "Janiel",  phone: "5511963611460" },
];

function brDateTime(d = new Date()) {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(d);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    let body: any = {};
    try { body = await req.json(); } catch { /* vazio */ }
    const windowMin = Math.max(5, Math.min(1440, Number(body?.window_minutes ?? 30)));
    const overridePhones: string[] | undefined = Array.isArray(body?.phones) ? body.phones : undefined;

    const since = new Date(Date.now() - windowMin * 60_000).toISOString();

    const { data: events, error } = await admin
      .from("k2cob_unlock_events")
      .select("id, unlock_kind, success, already_used_in_cycle, client_name, phone, ixc_contrato_id, motivo, created_at, navigation_confirmed")
      .gte("created_at", since)
      .order("created_at", { ascending: true });
    if (error) throw error;

    const { data: closed } = await admin
      .from("k2cob_conversations")
      .select("id, phone, outcome, closed_at")
      .gte("closed_at", since)
      .eq("status", "encerrada");

    const confSucesso = events?.filter((e) => e.unlock_kind === "confianca" && e.success).length ?? 0;
    const confFalha   = events?.filter((e) => e.unlock_kind === "confianca" && !e.success).length ?? 0;
    const espSucesso  = events?.filter((e) => e.unlock_kind === "especial"  && e.success).length ?? 0;
    const espFalha    = events?.filter((e) => e.unlock_kind === "especial"  && !e.success).length ?? 0;

    const totalTentativas = events?.length ?? 0;
    const totalSucesso    = confSucesso + espSucesso;
    const totalNavegou    = events?.filter((e) => e.navigation_confirmed === true).length ?? 0;
    const encerradosPelaIA = closed?.filter((c) => (c.outcome ?? "").startsWith("ia_")).length ?? 0;

    const linhasDetalhe = (events ?? []).slice(-15).map((e) => {
      const hora = new Date(e.created_at).toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });
      const kind = e.unlock_kind === "confianca" ? "Conf" : "Esp24h";
      const status = e.success ? "✅" : (e.already_used_in_cycle ? "⚠️jáusado" : "❌");
      const nome = (e.client_name ?? "—").slice(0, 24);
      return `  ${hora} ${status} ${kind} · ${nome} · ctr ${e.ixc_contrato_id ?? "—"}`;
    }).join("\n") || "  (sem eventos no período)";

    const janelaLabel = `${brDateTime(new Date(Date.now() - windowMin * 60_000))} → ${brDateTime()}`;

    const message =
      `🔓 *K2Cob · Desbloqueios Isabela (últimos ${windowMin} min)*\n` +
      `🕒 ${janelaLabel}\n\n` +
      `*Resumo*\n` +
      `• Tentativas: ${totalTentativas} · Sucesso: ${totalSucesso}\n` +
      `• Confiança: ${confSucesso} ok / ${confFalha} falha\n` +
      `• Especial 24h: ${espSucesso} ok / ${espFalha} falha\n` +
      `• Cliente confirmou navegação: ${totalNavegou}\n` +
      `• Atendimentos K2Cob encerrados pela IA: ${encerradosPelaIA}\n\n` +
      `*Últimos eventos*\n${linhasDetalhe}`;

    // Envio via Meta Cloud (mesma mecânica do renovacao-report-hourly)
    let creds: Awaited<ReturnType<typeof getCloudCredentials>> | null = null;
    try { creds = await getCloudCredentials(admin); } catch (e) {
      console.warn("[k2cob-unlock-report] credenciais Meta Cloud indisponíveis:", (e as Error).message);
    }

    const destinatarios = overridePhones?.length
      ? overridePhones.map((p) => ({ nome: p, phone: p }))
      : DESTINATARIOS_DEFAULT;

    const envios: Array<{ phone: string; nome: string; ok: boolean; error?: string }> = [];
    if (creds) {
      for (const d of destinatarios) {
        try {
          await sendText(creds, d.phone, message);
          envios.push({ phone: d.phone, nome: d.nome, ok: true });
        } catch (e) {
          envios.push({ phone: d.phone, nome: d.nome, ok: false, error: (e as Error).message });
        }
      }
    }

    return new Response(JSON.stringify({
      ok: true,
      window_minutes: windowMin,
      total_events: totalTentativas,
      total_success: totalSucesso,
      destinatarios: envios,
    }, null, 2), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[k2cob-unlock-report]", (e as Error).stack || (e as Error).message);
    return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
