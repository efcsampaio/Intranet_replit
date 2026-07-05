// Auto-dispatch da mensagem de confirmação (24h) para clientes do dia seguinte.
// Fluxo:
//   1. Re-sincroniza a agenda com o IXC (pega clientes recém-cadastrados).
//   2. Seleciona installation_contacts para AMANHÃ (data local Brasil) que
//      ainda não receberam WhatsApp (whatsapp_sent_at IS NULL) e cujo
//      status_contato seja 'nao_contatado'.
//   3. Dispara o template k2_cecilia_confirmacao_direta para cada um via
//      a função existente agenda-instalacoes-notify.
//
// Agendado via pg_cron:
//   - 21:00 UTC (18:00 BRT) diariamente — dispara para todos do dia seguinte.
//   - A cada 5 min das 21:05 às 02:55 UTC — pega novos clientes que
//     entraram após o disparo principal.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { botDispatchGuard } from "../_shared/business-hours.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// Retorna a data (YYYY-MM-DD) de "amanhã" no fuso America/Sao_Paulo.
function tomorrowBR(): string {
  const now = new Date();
  const brt = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  brt.setUTCDate(brt.getUTCDate() + 1);
  return brt.toISOString().slice(0, 10);
}

function todayBR(): string {
  const now = new Date();
  const brt = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  return brt.toISOString().slice(0, 10);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  // Permite override via body: { target: "today" | "tomorrow", target_date: "YYYY-MM-DD" }
  let bodyIn: any = {};
  try { bodyIn = await req.json(); } catch { /* ignore */ }

  const _botGuard = botDispatchGuard(bodyIn, corsHeaders);
  if (_botGuard) return _botGuard;


  const startedAt = new Date().toISOString();
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false },
  });

  try {
    // 1) Sincroniza com IXC (silencioso, apenas logs internos).
    try {
      const syncRes = await fetch(
        `${SUPABASE_URL}/functions/v1/agenda-instalacoes-sync`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${SERVICE_KEY}`,
          },
          body: JSON.stringify({ days_ahead: 3 }),
        },
      );
      const syncJson = await syncRes.json().catch(() => ({}));
      console.log("[auto-dispatch] sync:", syncJson);
    } catch (e) {
      console.error("[auto-dispatch] sync falhou:", e);
    }

    // 2) Determina dia-alvo e modo.
    //    mode "reforco" → today, status=aguardando, ainda sem reforço enviado
    //    default → tomorrow, status=nao_contatado, sem nada enviado
    const mode: string = bodyIn?.mode ?? "default";
    const isReforco = mode === "reforco";
    const dayBR: string =
      bodyIn?.target_date ??
      (isReforco || bodyIn?.target === "today" ? todayBR() : tomorrowBR());
    const startUtc = `${dayBR}T03:00:00.000Z`;
    const endDate = new Date(`${dayBR}T03:00:00.000Z`);
    endDate.setUTCDate(endDate.getUTCDate() + 1);
    const endUtc = endDate.toISOString();

    let query = admin
      .from("installation_contacts")
      .select("id, client_name, phone, whatsapp_sent_at, whatsapp_message, status_contato, scheduled_at")
      .gte("scheduled_at", startUtc)
      .lt("scheduled_at", endUtc);

    if (isReforco) {
      // Cliente já recebeu o template direto e não respondeu (status segue "aguardando")
      query = query.eq("status_contato", "aguardando").not("whatsapp_sent_at", "is", null);
    } else {
      query = query.is("whatsapp_sent_at", null).eq("status_contato", "nao_contatado");
    }
    // Pula clientes que já confirmaram (via botão "manter agendamento" da rotina de antecipação)
    query = query.eq("confirmed_keep_original", false);

    const { data: rows, error } = await query;
    if (error) throw error;

    // No reforço, evita reenviar para quem já recebeu o template de reforço
    const pending = (rows ?? []).filter((r: any) => {
      if (!isReforco) return true;
      const msg = String(r.whatsapp_message ?? "");
      return !msg.includes("Desculpe a insistência");
    });
    console.log(
      `[auto-dispatch] mode=${mode} ${pending.length} pendente(s) para ${dayBR} (BRT)`,
    );

    let sent = 0;
    let failed = 0;
    const failures: Array<{ id: string; error: string }> = [];

    const tipoEnvio = isReforco ? "confirmacao_reforco" : "confirmacao_24h";

    for (const r of pending) {
      try {
        const res = await fetch(
          `${SUPABASE_URL}/functions/v1/agenda-instalacoes-notify`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${SERVICE_KEY}`,
            },
            body: JSON.stringify({
              installation_id: r.id,
              tipo: tipoEnvio,
            }),
          },
        );
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json?.ok) {
          failed++;
          failures.push({ id: r.id, error: json?.error ?? `HTTP ${res.status}` });
          console.error("[auto-dispatch] notify falhou:", r.id, json);
        } else {
          sent++;
        }
      } catch (e) {
        failed++;
        failures.push({ id: r.id, error: String((e as any)?.message ?? e) });
        console.error("[auto-dispatch] erro envio:", r.id, e);
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        mode,
        started_at: startedAt,
        target_date_brt: dayBR,
        candidates: pending.length,
        sent,
        failed,
        failures,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("[auto-dispatch] erro:", e);
    return new Response(
      JSON.stringify({ ok: false, error: String((e as any)?.message ?? e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
