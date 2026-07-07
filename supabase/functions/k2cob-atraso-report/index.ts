// k2cob-atraso-report
// Relatório D+1..D+7 (bucket atr_ate_7) enviado a cada 30min ao WhatsApp
// do Edson (5511981969605). Janela comercial SP 09h-19h, seg-sáb.
// Métricas: enviados últ. 30min + acumulado do dia + fila restante + respostas.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { resolveEvolutionInstance, sendEvolutionText } from "../_shared/evolution.ts";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const DESTINO = "5511981969605"; // Edson

function nowInSaoPaulo(): { hour: number; weekday: number } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    hour: "numeric", hour12: false, weekday: "short",
  });
  const parts = fmt.formatToParts(new Date());
  const hourStr = parts.find((p) => p.type === "hour")?.value ?? "0";
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const map: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  return { hour: Number(hourStr), weekday: map[wd] ?? 1 };
}

function nowBRTLabel(): string {
  return new Date().toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  });
}

async function sendToPhone(phone: string, text: string): Promise<{ via: string; ok: boolean; error?: string }> {
  const url = Deno.env.get("EVOLUTION_API_URL") || "";
  const apiKey = Deno.env.get("EVOLUTION_API_KEY") || "";
  const hint = Deno.env.get("EVOLUTION_INSTANCE") || "";
  if (url && apiKey) {
    try {
      const { instance } = await resolveEvolutionInstance({ url, apiKey, hint });
      const r = await sendEvolutionText({ url, apiKey, instance, phone, text });
      if (r.ok) return { via: "evolution", ok: true };
    } catch (e) {
      console.warn("[atraso-report] evolution throw", e instanceof Error ? e.message : String(e));
    }
  }
  const creds = getCloudCredentials();
  if (!creds) return { via: "none", ok: false, error: "no meta creds" };
  const r = await sendText({ creds, phone, text });
  return { via: "meta", ok: r.ok, error: r.ok ? undefined : (r.error ?? `status ${r.status}`) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    const dryRun = !!(body as any)?.dry_run;
    const force = !!(body as any)?.force;

    if (!force) {
      const { hour, weekday } = nowInSaoPaulo();
      // seg-sáb 09h-19h SP
      if (weekday === 7 || hour < 9 || hour >= 19) {
        return new Response(JSON.stringify({ ok: true, skipped: "outside_window", hour, weekday }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    // Janelas: últ. 30min e "hoje" (00:00 SP)
    const now = new Date();
    const sinceHalfHour = new Date(now.getTime() - 30 * 60_000).toISOString();
    // 00:00 SP em UTC
    const spDateStr = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(now); // YYYY-MM-DD
    const startOfDaySP = new Date(`${spDateStr}T00:00:00-03:00`).toISOString();

    // Envios do bucket atr_ate_7 (últ. 30min e hoje) por dias_atraso_at_send
    const [outreach30, outreachDay, filaRes] = await Promise.all([
      admin.from("k2cob_outreach")
        .select("id, template_name, dias_atraso_at_send")
        .eq("bucket_key", "atr_ate_7")
        .gte("sent_at", sinceHalfHour),
      admin.from("k2cob_outreach")
        .select("id, template_name, dias_atraso_at_send, replied_at")
        .eq("bucket_key", "atr_ate_7")
        .gte("sent_at", startOfDaySP),
      admin.from("k2cob_contratos_alvo")
        .select("id, dias_atraso", { count: "exact", head: false })
        .eq("status_label", "em_atraso")
        .gte("dias_atraso", 1)
        .lte("dias_atraso", 7),
    ]);

    const rows30 = (outreach30.data ?? []) as any[];
    const rowsDay = (outreachDay.data ?? []) as any[];
    const fila = (filaRes.data ?? []) as any[];

    // Enviados hoje por contract? Basta contar rows.
    const enviados30 = rows30.length;
    const enviadosDia = rowsDay.length;
    const respostasDia = rowsDay.filter((r) => r.replied_at).length;
    const pct = enviadosDia > 0 ? Math.round((respostasDia / enviadosDia) * 100) : 0;

    // Breakdown por template (dia)
    const tplCount = (arr: any[]) => arr.reduce<Record<string, number>>((acc, r) => {
      const t = String(r.template_name ?? "—");
      acc[t] = (acc[t] ?? 0) + 1;
      return acc;
    }, {});
    const tplDia = tplCount(rowsDay);
    const tpl30 = tplCount(rows30);

    // Fila restante por dias
    const filaPorDia = fila.reduce<Record<number, number>>((acc, r) => {
      const d = Number(r.dias_atraso ?? 0);
      acc[d] = (acc[d] ?? 0) + 1;
      return acc;
    }, {});
    const filaTotal = fila.length;

    // Enviados hoje por dias
    const diaBreakdown = rowsDay.reduce<Record<number, number>>((acc, r) => {
      const d = Number(r.dias_atraso_at_send ?? 0);
      acc[d] = (acc[d] ?? 0) + 1;
      return acc;
    }, {});

    const linhas: string[] = [];
    linhas.push(`📊 *K2Cob D+1..D+7 — ${nowBRTLabel()} (SP)*`);
    linhas.push(``);
    linhas.push(`⏱ *Últimos 30 min*`);
    linhas.push(`Disparos: *${enviados30}*`);
    if (enviados30 > 0) {
      for (const [t, n] of Object.entries(tpl30)) linhas.push(`   • ${t}: ${n}`);
    }
    linhas.push(``);
    linhas.push(`📅 *Acumulado do dia*`);
    linhas.push(`Disparos: *${enviadosDia}* | Respostas: *${respostasDia}* (${pct}%)`);
    for (const [t, n] of Object.entries(tplDia)) linhas.push(`   • ${t}: ${n}`);
    if (Object.keys(diaBreakdown).length) {
      const parts = Object.keys(diaBreakdown)
        .sort((a, b) => Number(a) - Number(b))
        .map((d) => `D+${d}: ${diaBreakdown[Number(d)]}`);
      linhas.push(`Por dia: ${parts.join(" | ")}`);
    }
    linhas.push(``);
    linhas.push(`📥 *Fila restante D+1..D+7*: *${filaTotal}*`);
    if (filaTotal > 0) {
      const parts = Object.keys(filaPorDia)
        .sort((a, b) => Number(a) - Number(b))
        .map((d) => `D+${d}: ${filaPorDia[Number(d)]}`);
      linhas.push(parts.join(" | "));
    }

    const texto = linhas.join("\n");

    if (dryRun) {
      return new Response(JSON.stringify({ ok: true, dry_run: true, texto }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const result = await sendToPhone(DESTINO, texto);
    return new Response(JSON.stringify({
      ok: true, enviados30, enviadosDia, respostasDia, filaTotal, result,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("[k2cob-atraso-report] error", e);
    return new Response(JSON.stringify({ error: String((e as any)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
