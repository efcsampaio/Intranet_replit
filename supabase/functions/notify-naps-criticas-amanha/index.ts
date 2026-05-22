// Envia ao contato master (crm_master_contact) um resumo das instalações de
// amanhã cujas NAPs estão em status CRÍTICO conforme limites por capacidade:
//   8p: >6 ativos | 16p: >14 ativos | 24p: >23 ativos
// Envia via Evolution API (handoff-sender).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { sendHandoffText, evolutionConfigured } from "../_shared/handoff-sender.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

function isCritico(cap: number | null, ativos: number | null): boolean {
  if (!cap || ativos == null) return false;
  if (cap === 8) return ativos > 6;
  if (cap === 16) return ativos > 14;
  if (cap === 24) return ativos > 23;
  // fallback percentual
  return (ativos / cap) * 100 > 86;
}

function fmtPeriodo(p: string | null): string {
  return p ? ` (${p})` : "";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    if (!evolutionConfigured()) {
      return new Response(JSON.stringify({ error: "Evolution API não configurada" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    // data alvo (default = amanhã em BRT)
    const body = await req.json().catch(() => ({}));
    let targetDate: string;
    if (body.date) {
      targetDate = body.date;
    } else {
      const now = new Date();
      const brt = new Date(now.getTime() - 3 * 3600 * 1000);
      brt.setUTCDate(brt.getUTCDate() + 1);
      targetDate = brt.toISOString().slice(0, 10);
    }

    // destinatário: override por body.phone, senão contato master ativo
    let destPhone: string | undefined = body.phone;
    let destName = "destino custom";
    if (!destPhone) {
      const { data: master } = await admin
        .from("crm_master_contact")
        .select("phone, name")
        .eq("active", true)
        .limit(1)
        .maybeSingle();
      destPhone = master?.phone;
      destName = master?.name ?? "master";
    }

    if (!destPhone) {
      return new Response(JSON.stringify({ error: "destinatário não encontrado" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // instalações do dia alvo em janela BRT (00:00-23:59 BRT => 03:00 UTC do dia até 03:00 UTC do próximo)
    const ini = `${targetDate}T03:00:00.000Z`;
    const fim = new Date(new Date(ini).getTime() + 24 * 3600 * 1000).toISOString();

    const { data: rows, error } = await admin
      .from("installation_contacts")
      .select("client_name, os_id, scheduled_at, periodo, endereco, numero, bairro, city, prefixo_nap_sugerida")
      .gte("scheduled_at", ini)
      .lt("scheduled_at", fim)
      .not("prefixo_nap_sugerida", "is", null)
      .order("scheduled_at");

    if (error) throw error;

    // busca ocupação das NAPs
    const prefixos = Array.from(new Set((rows ?? []).map((r) => r.prefixo_nap_sugerida).filter(Boolean)));
    const { data: ocup } = await admin
      .from("nap_ocupacao")
      .select("numero_nap, capacidade, total_ativos, ocupacao_pct")
      .in("numero_nap", prefixos as string[]);

    const ocupMap = new Map((ocup ?? []).map((o) => [String(o.numero_nap), o]));

    const criticas = (rows ?? [])
      .map((r) => {
        const o = ocupMap.get(String(r.prefixo_nap_sugerida));
        return { ...r, ocup: o };
      })
      .filter((r) => r.ocup && isCritico(r.ocup.capacidade, r.ocup.total_ativos));

    // formata data BR
    const [yyyy, mm, dd] = targetDate.split("-");
    const dataBR = `${dd}/${mm}/${yyyy}`;

    let texto: string;
    if (criticas.length === 0) {
      texto = `✅ *Agenda ${dataBR}* — nenhuma instalação em NAP crítica. Tudo limpo!`;
    } else {
      const linhas = criticas.map((r, i) => {
        const cap = r.ocup!.capacidade;
        const at = r.ocup!.total_ativos;
        const pct = Number(r.ocup!.ocupacao_pct ?? 0).toFixed(0);
        const end = [r.endereco, r.numero, r.bairro].filter(Boolean).join(", ") || r.city || "—";
        const hora = r.scheduled_at
          ? new Date(new Date(r.scheduled_at).getTime() - 3 * 3600 * 1000)
              .toISOString().slice(11, 16)
          : "--:--";
        return [
          `*${i + 1}. ${r.client_name || "Sem nome"}* — OS #${r.os_id ?? "—"}`,
          `   🕐 ${hora}${fmtPeriodo(r.periodo)}`,
          `   📍 ${end}`,
          `   🔌 NAP *${r.prefixo_nap_sugerida}* — *${at}/${cap}* (${pct}%) 🔴`,
        ].join("\n");
      }).join("\n\n");

      texto = [
        `🔴 *NAPs CRÍTICAS — Agenda ${dataBR}*`,
        `${criticas.length} ${criticas.length === 1 ? "instalação" : "instalações"} em NAP crítica`,
        "",
        linhas,
        "",
        "➡️ Avaliar reaproveitamento de cancelados ou expansão antes da visita.",
      ].join("\n");
    }

    const r = await sendHandoffText({ phone: master.phone, text: texto });

    return new Response(
      JSON.stringify({
        ok: r.ok,
        target_date: targetDate,
        criticas_count: criticas.length,
        sent_to: master.phone,
        send_result: r,
        texto,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e: any) {
    console.error("notify-naps-criticas-amanha error:", e);
    return new Response(JSON.stringify({ error: String(e?.message ?? e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
