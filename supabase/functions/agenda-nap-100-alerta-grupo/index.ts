// Varre instalações agendadas (próximos N dias) e envia ao grupo
// "Suporte Avançado K2" um alerta consolidado com as caixas (NAPs)
// que estão com 100%+ de ocupação. Dedupe por (instalação, prefixo)
// via installation_contacts.nap_alert_sent_at.
//
// Disparo: chamada manual OU cron diário.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { resolveEvolutionInstance, sendEvolutionText } from "../_shared/evolution.ts";
import { notifyAdminsPush, sendInfraFallbackWhatsapp } from "../_shared/notify-admins-push.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const INFRA_GROUP_JID = Deno.env.get("INFRA_GROUP_JID") || "5511981969605-1610736123@g.us";
const FULL_THRESHOLD = 100;

function fmtData(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  const brt = new Date(d.getTime() - 3 * 3600 * 1000);
  const dd = String(brt.getUTCDate()).padStart(2, "0");
  const mm = String(brt.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const url = new URL(req.url);
    const body = await req.json().catch(() => ({} as Record<string, unknown>));
    const daysAhead = Number(body?.days_ahead ?? url.searchParams.get("days_ahead") ?? 14);
    const force = body?.force === true || url.searchParams.get("force") === "1";
    const dryRun = body?.dry_run === true || url.searchParams.get("dry_run") === "1";

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

    // Janela: hoje 00:00 BRT até +daysAhead
    const hojeBrt = new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
    const inicio = new Date(`${hojeBrt}T00:00:00-03:00`);
    const fim = new Date(inicio.getTime() + daysAhead * 24 * 3600 * 1000);

    const { data: contatos, error: cErr } = await admin
      .from("installation_contacts")
      .select("id, os_id, client_name, scheduled_at, periodo, endereco, numero, bairro, city, prefixo_nap_sugerida, nap_alert_sent_at, nap_alert_prefixo, status_ixc")
      .gte("scheduled_at", inicio.toISOString())
      .lte("scheduled_at", fim.toISOString())
      .not("prefixo_nap_sugerida", "is", null);

    if (cErr) throw cErr;

    // Filtra: ignora finalizadas e dedupe
    const candidatos = (contatos ?? []).filter((c: any) => {
      if (String(c.status_ixc ?? "").toUpperCase() === "F") return false;
      if (!force && c.nap_alert_sent_at && c.nap_alert_prefixo === c.prefixo_nap_sugerida) return false;
      return true;
    });

    if (candidatos.length === 0) {
      return new Response(JSON.stringify({ ok: true, skipped: "sem_candidatos", janela: { inicio, fim } }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Busca ocupação das NAPs envolvidas
    const prefixos = Array.from(new Set(candidatos.map((c: any) => c.prefixo_nap_sugerida)));
    const { data: ocupacoes } = await admin
      .from("nap_ocupacao")
      .select("numero_nap, capacidade, total_ativos, cancelados_ultimo_ano, ocupacao_pct")
      .in("numero_nap", prefixos);
    const ocupMap = new Map<string, any>();
    (ocupacoes ?? []).forEach((o: any) => ocupMap.set(o.numero_nap, o));

    // Agrupa por NAP que tem >=100%
    type Item = { prefixo: string; pct: number; cap: number; ativos: number; cancelados: number; instalacoes: any[] };
    const grupo = new Map<string, Item>();
    const idsParaMarcar: string[] = [];

    for (const c of candidatos) {
      const o = ocupMap.get(c.prefixo_nap_sugerida);
      if (!o) continue;
      const pct = Number(o.ocupacao_pct ?? 0);
      if (pct < FULL_THRESHOLD) continue;
      const key = c.prefixo_nap_sugerida;
      if (!grupo.has(key)) {
        grupo.set(key, {
          prefixo: key,
          pct,
          cap: Number(o.capacidade ?? 0),
          ativos: Number(o.total_ativos ?? 0),
          cancelados: Number(o.cancelados_ultimo_ano ?? 0),
          instalacoes: [],
        });
      }
      grupo.get(key)!.instalacoes.push(c);
      idsParaMarcar.push(c.id);
    }

    if (grupo.size === 0) {
      return new Response(JSON.stringify({ ok: true, skipped: "nenhuma_nap_100", checados: candidatos.length }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const itens = Array.from(grupo.values()).sort((a, b) => b.pct - a.pct);
    const totalInst = itens.reduce((s, i) => s + i.instalacoes.length, 0);

    const linhas: string[] = [
      `🚨 *Caixas LOTADAS com instalações agendadas*`,
      ``,
      `Janela: próximos ${daysAhead} dias · ${itens.length} NAP(s) · ${totalInst} instalação(ões)`,
      ``,
    ];
    for (const it of itens) {
      const cancelLine = it.cancelados > 0
        ? ` · 📉 ${it.cancelados} cancel. 12m (porta reaproveitável)`
        : ``;
      linhas.push(`🔌 *${it.prefixo}* — ${it.ativos}/${it.cap} (${it.pct.toFixed(0)}%)${cancelLine}`);
      for (const inst of it.instalacoes) {
        const end = [inst.endereco, inst.numero, inst.bairro].filter(Boolean).join(", ") || inst.city || "—";
        const per = inst.periodo ? ` ${inst.periodo}` : "";
        linhas.push(`   • ${fmtData(inst.scheduled_at)}${per} · OS #${inst.os_id ?? "—"} · ${inst.client_name ?? "Sem nome"} — ${end}`);
      }
      linhas.push(``);
    }
    linhas.push(`➡️ Validar disponibilidade de porta, reaproveitar cancelados ou expandir antes da visita técnica.`);
    const texto = linhas.join("\n");

    if (dryRun) {
      return new Response(JSON.stringify({ ok: true, dry_run: true, total_naps: itens.length, total_inst: totalInst, texto }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // TEMPORÁRIO: Evolution instável → envia direto pela Meta Cloud aos
    // celulares fixos da infra (Edson/Danilo/Cleyton).
    let enviado = false;
    const resp: any = { via: "meta_direct" };
    try {
      await sendInfraFallbackWhatsapp(texto);
      enviado = true;
    } catch (e) {
      console.error("[agenda-nap-100-alerta-grupo] meta direct fail", e);
      resp.error = String((e as any)?.message ?? e);
    }

    // Sempre tenta enviar para o grupo via Evolution (best-effort). v2
    console.log("[agenda-nap-100-alerta-grupo] iniciando tentativa Evolution v2");
    {
      const evoUrl = Deno.env.get("EVOLUTION_API_URL") || "";
      const evoKey = Deno.env.get("EVOLUTION_API_KEY") || "";
      const evoHint = Deno.env.get("EVOLUTION_INSTANCE") || "";
      try {
        const { instance } = await resolveEvolutionInstance({ url: evoUrl, apiKey: evoKey, hint: evoHint });
        const r = await sendEvolutionText({ url: evoUrl, apiKey: evoKey, instance, phone: INFRA_GROUP_JID, text: texto });
        resp.evolution = { ok: r.ok, status: r.status, response: r.response };
        console.log("[agenda-nap-100-alerta-grupo] evolution result", JSON.stringify(resp.evolution));
      } catch (e) {
        resp.evolution = { error: String((e as any)?.message ?? e) };
        console.error("[agenda-nap-100-alerta-grupo] evolution fail", e);
      }
    }


    {
      // Dedupe sempre (envio principal OU fallback Meta) — evita repetição diária.
      const nowIso = new Date().toISOString();
      for (const it of itens) {
        const ids = it.instalacoes.map((i: any) => i.id);
        if (ids.length === 0) continue;
        await admin
          .from("installation_contacts")
          .update({ nap_alert_sent_at: nowIso, nap_alert_prefixo: it.prefixo })
          .in("id", ids);
      }
    }

    return new Response(JSON.stringify({
      ok: true,
      enviado,
      grupo: INFRA_GROUP_JID,
      total_naps: itens.length,
      total_inst: totalInst,
      resp,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("[agenda-nap-100-alerta-grupo] erro", e);
    return new Response(JSON.stringify({ error: String((e as any)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
