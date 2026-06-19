// Dispara alerta WhatsApp para a equipe de infraestrutura SOMENTE quando uma
// instalação agendada cai em uma NAP com ocupação >= 100% (caixa cheia).
// Inclui histórico de cancelamentos da NAP nos últimos 12 meses.
// Envia via Evolution API para o grupo "Suporte Avançado K2" (alertas internos
// sempre via Evolution; Meta Cloud é reservado para comunicação com cliente).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { resolveEvolutionInstance, sendEvolutionText } from "../_shared/evolution.ts";
import { notifyAdminsPush, sendInfraFallbackWhatsapp } from "../_shared/notify-admins-push.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// Grupo "Suporte Avançado K2" — mesmo JID do cron diário agenda-nap-100-alerta-grupo
const INFRA_GROUP_JID = Deno.env.get("INFRA_GROUP_JID") || "5511981969605-1610736123@g.us";

// Disparo apenas para caixas cheias (>= 100%).
const FULL_THRESHOLD = 100; // %

function fmtData(iso: string | null): string {
  if (!iso) return "data indefinida";
  const d = new Date(iso);
  // BRT: UTC-3
  const brt = new Date(d.getTime() - 3 * 3600 * 1000);
  const dd = String(brt.getUTCDate()).padStart(2, "0");
  const mm = String(brt.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = brt.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

function severityEmoji(_pct: number): { emoji: string; label: string } {
  return { emoji: "🔴", label: "CHEIA (100%)" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    const installationId: string | undefined = body.installation_contact_id;
    const force = !!body.force;
    if (!installationId) {
      return new Response(JSON.stringify({ error: "installation_contact_id obrigatório" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const { data: contact, error: cErr } = await admin
      .from("installation_contacts")
      .select(
        "id, client_name, scheduled_at, periodo, endereco, numero, bairro, city, prefixo_nap_sugerida, nap_alert_sent_at, nap_alert_prefixo, os_id",
      )
      .eq("id", installationId)
      .maybeSingle();

    if (cErr || !contact) {
      return new Response(JSON.stringify({ error: "contact não encontrado", details: cErr }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const prefixo = contact.prefixo_nap_sugerida;
    if (!prefixo) {
      return new Response(JSON.stringify({ skipped: "sem prefixo_nap_sugerida" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Dedupe: se já notificou pra mesma NAP, não envia de novo (a menos que force)
    if (!force && contact.nap_alert_sent_at && contact.nap_alert_prefixo === prefixo) {
      return new Response(
        JSON.stringify({ skipped: "ja_notificado", sent_at: contact.nap_alert_sent_at }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Busca ocupação da NAP
    const { data: ocup } = await admin
      .from("nap_ocupacao")
      .select("numero_nap, capacidade, total_ativos, cancelados_ultimo_ano, ocupacao_pct")
      .eq("numero_nap", prefixo)
      .maybeSingle();

    if (!ocup) {
      return new Response(JSON.stringify({ skipped: "nap_nao_encontrada", prefixo }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const pct = Number(ocup.ocupacao_pct ?? 0);
    if (!force && pct < FULL_THRESHOLD) {
      return new Response(JSON.stringify({ skipped: "nap_abaixo_de_100", pct }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { emoji, label } = severityEmoji(pct);
    const cancelados = Number(ocup.cancelados_ultimo_ano ?? 0);
    const histLine = cancelados > 0
      ? `📉 Últimos 12 meses: *${cancelados}* ${cancelados === 1 ? "cliente cancelado" : "clientes cancelados"} nesta NAP — possível porta a reaproveitar.`
      : "📉 Últimos 12 meses: *sem cancelamentos* registrados nesta NAP.";

    const enderecoFull = [contact.endereco, contact.numero, contact.bairro]
      .filter(Boolean)
      .join(", ");

    const dataStr = fmtData(contact.scheduled_at);
    const periodoStr = contact.periodo ? ` (${contact.periodo})` : "";

    const texto = [
      `${emoji} *Alerta de Capacidade — NAP em ${label}*`,
      "",
      `📅 Instalação agendada para *${dataStr}*${periodoStr}`,
      `👤 Cliente: *${contact.client_name || "Sem nome"}* — OS #${contact.os_id ?? "—"}`,
      `📍 Endereço: ${enderecoFull || contact.city || "—"}`,
      "",
      `🔌 NAP sugerida: *${prefixo}*`,
      `📊 Ocupação atual: *${ocup.total_ativos}/${ocup.capacidade}* (${pct.toFixed(0)}%)`,
      histLine,
      "",
      `➡️ *Ação sugerida:* validar disponibilidade de porta, considerar reaproveitamento de cancelados ou expansão antes da visita técnica.`,
    ].join("\n");

    const evoUrl = Deno.env.get("EVOLUTION_API_URL") || "";
    const evoKey = Deno.env.get("EVOLUTION_API_KEY") || "";
    const evoHint = Deno.env.get("EVOLUTION_INSTANCE") || "";

    let enviado = false;
    let resp: any = null;
    try {
      const { instance } = await resolveEvolutionInstance({ url: evoUrl, apiKey: evoKey, hint: evoHint });
      const r = await sendEvolutionText({ url: evoUrl, apiKey: evoKey, instance, phone: INFRA_GROUP_JID, text: texto });
      resp = { ok: r.ok, status: r.status, response: r.response };
      enviado = r.ok;
    } catch (e) {
      console.error("[nap-alerta-infra] evolution fail", e);
      resp = { error: String((e as any)?.message ?? e) };
    }

    if (!enviado) {
      // Fallback: envia o texto COMPLETO via Meta Cloud aos números fixos da infra
      // (Meta não envia para grupos, então mandamos individualmente).
      await sendInfraFallbackWhatsapp(texto);
      await notifyAdminsPush({
        title: `⚠️ NAP ${prefixo} ${pct.toFixed(0)}% com instalação`,
        body: `Evolution falhou — alerta enviado via Meta aos celulares da infra. OS #${contact.os_id ?? "—"} — ${contact.client_name ?? "Sem nome"}.`,
        dedupeKey: `nap-alerta-infra-${prefixo}-${installationId}`,
      });
      // Marca como notificado mesmo via fallback para não repetir.
      await admin
        .from("installation_contacts")
        .update({
          nap_alert_sent_at: new Date().toISOString(),
          nap_alert_prefixo: prefixo,
        })
        .eq("id", installationId);
    } else {
      await admin
        .from("installation_contacts")
        .update({
          nap_alert_sent_at: new Date().toISOString(),
          nap_alert_prefixo: prefixo,
        })
        .eq("id", installationId);
    }

    return new Response(
      JSON.stringify({ ok: true, enviado, grupo: INFRA_GROUP_JID, prefixo, pct, cancelados, resp, texto }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("agenda-nap-alerta-infra error:", e);
    return new Response(JSON.stringify({ error: String(e?.message ?? e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
