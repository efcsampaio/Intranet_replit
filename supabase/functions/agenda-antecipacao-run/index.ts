// Rotina diária de antecipação de instalações.
// Roda às 19h BRT (22h UTC), seg-sáb. Verifica vagas em D+1 e convida
// clientes agendados em D+2..D+14 a anteciparem via template WhatsApp.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  getCloudCredentials,
  sendTemplate,
  firstName,
  sanitizePhone,
} from "../_shared/whatsapp-cloud.ts";
import { botDispatchGuard } from "../_shared/business-hours.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const TEMPLATE_NAME = Deno.env.get("ANTECIPACAO_TEMPLATE_NAME") ||
  "agenda_antecipacao";
const TEMPLATE_LANG = Deno.env.get("ANTECIPACAO_TEMPLATE_LANG") || "pt_BR";
const REINVITE_COOLDOWN_HOURS = 72;

// Capacidade por dia da semana (0=domingo, 6=sábado)
function capacityFor(weekday: number): number {
  if (weekday === 0) return 0;
  if (weekday === 6) return 25;
  return 31;
}

// Retorna {YYYY-MM-DD, weekday} no fuso America/Sao_Paulo para "hoje + offsetDays".
function dateBR(offsetDays: number): { iso: string; weekday: number } {
  const now = new Date();
  const brt = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  brt.setUTCDate(brt.getUTCDate() + offsetDays);
  const iso = brt.toISOString().slice(0, 10);
  const weekday = brt.getUTCDay();
  return { iso, weekday };
}

// Converte YYYY-MM-DD BRT -> [startUtc, endUtc) cobrindo o dia local.
function dayRangeUtc(dayBR: string): { start: string; end: string } {
  const start = `${dayBR}T03:00:00.000Z`;
  const end = new Date(`${dayBR}T03:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  return { start, end: end.toISOString() };
}

function formatDateBR(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function periodoLabel(periodo?: string | null): string {
  const p = (periodo || "").toLowerCase();
  if (p.includes("manh")) return "manhã";
  if (p.includes("tarde")) return "tarde";
  if (p.includes("noite")) return "noite";
  return periodo || "a confirmar";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  let bodyIn: any = {};
  try { bodyIn = await req.json(); } catch { /* ignore */ }

  const _botGuard = botDispatchGuard(bodyIn, corsHeaders);
  if (_botGuard) return _botGuard;


  const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false },
  });

  try {
    // Sincroniza primeiro para ter números frescos
    try {
      await fetch(`${SUPABASE_URL}/functions/v1/agenda-instalacoes-sync`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${SERVICE_KEY}`,
        },
        body: JSON.stringify({ days_ahead: 16 }),
      });
    } catch (e) {
      console.error("[antecipacao] sync falhou:", e);
    }

    const today = dateBR(0);
    const target = bodyIn?.target_date
      ? { iso: String(bodyIn.target_date), weekday: new Date(`${bodyIn.target_date}T12:00:00Z`).getUTCDay() }
      : dateBR(1);

    const capacity = capacityFor(target.weekday);

    if (capacity === 0) {
      const note = "Domingo, sem instalações — rotina ignorada.";
      console.log("[antecipacao]", note);
      await admin.from("anticipation_runs").insert({
        run_date: today.iso, target_date: target.iso, weekday: target.weekday,
        capacity: 0, occupied: 0, vacancies: 0, invited: 0, notes: note,
      });
      return new Response(JSON.stringify({ ok: true, skipped: "sunday" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Conta ocupação atual em D+1 (ignora cancelados via status_ixc)
    const tgt = dayRangeUtc(target.iso);
    const { data: tgtRows, error: tgtErr } = await admin
      .from("installation_contacts")
      .select("id, status_ixc")
      .gte("scheduled_at", tgt.start)
      .lt("scheduled_at", tgt.end);
    if (tgtErr) throw tgtErr;
    const occupied = (tgtRows ?? []).filter((r: any) =>
      !["C", "CA", "CANC", "CANCELADA"].includes(String(r.status_ixc ?? "").toUpperCase())
    ).length;

    if (occupied >= capacity) {
      const note = `Dia seguinte cheio (${occupied}/${capacity}) — nenhuma sugestão de antecipação enviada.`;
      console.log("[antecipacao]", note);
      await admin.from("anticipation_runs").insert({
        run_date: today.iso, target_date: target.iso, weekday: target.weekday,
        capacity, occupied, vacancies: 0, invited: 0, notes: note,
      });
      return new Response(JSON.stringify({ ok: true, occupied, capacity, vacancies: 0 }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const vacancies = capacity - occupied;

    // Busca candidatos D+2..D+14 ordenados pela data mais próxima
    const startCand = dayRangeUtc(dateBR(2).iso).start;
    const endCand = dayRangeUtc(dateBR(14).iso).end;

    const { data: candRows, error: candErr } = await admin
      .from("installation_contacts")
      .select("id, client_name, phone, scheduled_at, periodo, status_ixc, anticipation_status, anticipation_invited_at, confirmed_keep_original")
      .gte("scheduled_at", startCand)
      .lt("scheduled_at", endCand)
      .eq("confirmed_keep_original", false)
      .order("scheduled_at", { ascending: true });
    if (candErr) throw candErr;

    const cooldownIso = new Date(Date.now() - REINVITE_COOLDOWN_HOURS * 3600 * 1000).toISOString();
    const eligible = (candRows ?? []).filter((r: any) => {
      if (!r.phone) return false;
      const sx = String(r.status_ixc ?? "").toUpperCase();
      if (["C", "CA", "CANC", "CANCELADA", "F", "FINALIZADA"].includes(sx)) return false;
      if (!r.anticipation_status) return true;
      if (r.anticipation_status === "invited") {
        return !r.anticipation_invited_at || r.anticipation_invited_at < cooldownIso;
      }
      // wants_anticipate / declined / anticipated → não reabordar
      return false;
    });

    const selected = eligible.slice(0, vacancies);

    const creds = getCloudCredentials();
    if (!creds) {
      console.error("[antecipacao] credenciais WhatsApp Cloud ausentes");
      await admin.from("anticipation_runs").insert({
        run_date: today.iso, target_date: target.iso, weekday: target.weekday,
        capacity, occupied, vacancies, invited: 0,
        notes: "Credenciais WhatsApp Cloud ausentes — nenhum convite enviado.",
      });
      return new Response(JSON.stringify({ ok: false, error: "no_whatsapp_credentials" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    let invited = 0;
    let failed = 0;
    const targetDateBR = formatDateBR(target.iso);

    for (const cand of selected) {
      const nome = firstName(cand.client_name) || "cliente";
      const dataAtual = `${formatDateBR((cand.scheduled_at as string).slice(0, 10))} (${periodoLabel(cand.periodo)})`;

      const result = await sendTemplate({
        creds,
        phone: cand.phone,
        templateName: TEMPLATE_NAME,
        language: TEMPLATE_LANG,
        variables: [nome, dataAtual, targetDateBR],
      });

      if (!result.ok) {
        failed++;
        console.error("[antecipacao] envio falhou", { id: cand.id, err: result.error });
        continue;
      }

      const nowIso = new Date().toISOString();
      const { error: updErr } = await admin
        .from("installation_contacts")
        .update({
          anticipation_status: "invited",
          anticipation_invited_at: nowIso,
          anticipation_target_date: target.iso,
          anticipation_original_scheduled_at: cand.scheduled_at,
        })
        .eq("id", cand.id);
      if (updErr) {
        console.error("[antecipacao] update falhou", cand.id, updErr.message);
      }

      // Registra disparo no histórico de WhatsApp para aparecer no modal de conversas
      try {
        const phoneNorm = sanitizePhone(cand.phone);
        const previewText =
          `Olá ${nome}! 👋\n\nSua instalação está agendada para *${dataAtual}*.\n\n` +
          `Surgiu uma vaga para *amanhã, ${targetDateBR}* — quer antecipar? ` +
          `Toque em *Quero antecipar* ou *Não, manter agendamento*.`;
        let convId: string | null = null;
        const { data: convExisting } = await admin
          .from("whatsapp_conversations")
          .select("id")
          .eq("phone", phoneNorm)
          .order("last_message_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (convExisting?.id) {
          convId = convExisting.id;
        } else {
          const { data: newConv } = await admin
            .from("whatsapp_conversations")
            .insert({ phone: phoneNorm, status: "open" })
            .select("id")
            .single();
          convId = newConv?.id ?? null;
        }
        if (convId) {
          await admin.from("whatsapp_messages").insert({
            conversation_id: convId,
            role: "bot",
            content: previewText,
            wa_message_id: result.messageId ?? null,
            status: "sent",
            metadata: {
              kind: "agenda_antecipacao",
              template: TEMPLATE_NAME,
              target_date: target.iso,
              installation_id: cand.id,
            },
          });
          await admin
            .from("whatsapp_conversations")
            .update({ last_message_at: nowIso })
            .eq("id", convId);
        }
      } catch (logErr) {
        console.error("[antecipacao] falha ao logar conversa", cand.id, logErr);
      }

      invited++;
    }

    const note = `target=${target.iso} cap=${capacity} occ=${occupied} vac=${vacancies} elig=${eligible.length} invited=${invited} failed=${failed}`;
    console.log("[antecipacao]", note);

    await admin.from("anticipation_runs").insert({
      run_date: today.iso, target_date: target.iso, weekday: target.weekday,
      capacity, occupied, vacancies, invited, notes: note,
    });

    return new Response(
      JSON.stringify({
        ok: true, target_date: target.iso, capacity, occupied, vacancies,
        eligible: eligible.length, invited, failed,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("[antecipacao] erro:", e);
    return new Response(
      JSON.stringify({ ok: false, error: String((e as any)?.message ?? e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
