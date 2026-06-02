// Monitora NAPs com >=5 clientes ativos. Se em um ciclo todos ficarem offline,
// dispara alarme (registro em nap_monitor_alarms + WhatsApp para infra via Evolution).
// Executado via pg_cron a cada 5 minutos.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { resolveEvolutionInstance, sendEvolutionText } from "../_shared/evolution.ts";
import { notifyAdminsPush } from "../_shared/notify-admins-push.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN");
const IXC_BASE = "https://sistemak2.com.br/webservice/v1";

// Grupo "Suporte Avançado K2" — bot só dispara mensagens informativas (não interage).
// whatsapp-webhook já filtra grupos (@g.us) antes de invocar a IA.
const INFRA_GROUP_JID = Deno.env.get("INFRA_GROUP_JID") || "5511981969605-1610736123@g.us";
const MIN_ATIVOS = 5;
const MIN_OFFLINE_CRITICO = 5;
const OFFLINE_CRITICO_RATIO = 0.7;
const MAX_NAPS_POR_CICLO = 250;
const MAX_ALARMES_SIMULTANEOS = 7; // acima disso provavelmente é fibra primária (alarme vem direto da OLT)
const CONCURRENCY = 4;

async function ixcRequest(endpoint: string, payload: Record<string, unknown>) {
  const res = await fetch(`${IXC_BASE}/${endpoint}`, {
    method: "POST",
    headers: {
      "ixcsoft": "listar",
      "Authorization": `Basic ${btoa(IXC_TOKEN!)}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(`IXC ${endpoint} ${res.status}`);
  return await res.json();
}

async function checarPrefixo(prefixo: string): Promise<{ ativos: number; online: number; offline: number }> {
  // Converte prefixo do BD ("809", "DG_1101", "ARG_42a") para o prefixo de login IXC.
  // Logins puramente numéricos (CA) são armazenados como "CA_<num>@..." no IXC.
  const queryPrefix = /^[0-9]+[a-z]?$/i.test(prefixo) ? `CA_${prefixo}` : prefixo;
  const resp = await ixcRequest("radusuarios", {
    qtype: "radusuarios.login",
    query: queryPrefix,
    oper: "L",
    page: "1",
    rp: "500",
    sortname: "radusuarios.login",
    sortorder: "asc",
  });
  const todos: any[] = Array.isArray(resp?.registros) ? resp.registros : [];
  const ativos = todos.filter((r) => String(r?.ativo ?? "").toUpperCase() === "S");
  let online = 0;
  for (const r of ativos) {
    const v = String(r?.online ?? "").toUpperCase();
    if (v === "S" || v === "1" || v === "TRUE") online++;
  }
  return { ativos: ativos.length, online, offline: ativos.length - online };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const url = new URL(req.url);
  const forcedPrefixo = String(url.searchParams.get("prefixo") || "").trim();
  // Modo teste: dispara mensagem fake no grupo para validar entrega
  if (url.searchParams.get("test") === "1") {
    const evoUrl = Deno.env.get("EVOLUTION_API_URL") || "";
    const evoKey = Deno.env.get("EVOLUTION_API_KEY") || "";
    const evoHint = Deno.env.get("EVOLUTION_INSTANCE") || "";
    try {
      const { instance } = await resolveEvolutionInstance({ url: evoUrl, apiKey: evoKey, hint: evoHint });
      const texto = [
        `🧪 *TESTE — Monitor de NAP*`,
        ``,
        `🔌 NAP: *477* (simulação)`,
        `👥 Clientes ativos: *8* (todos caíram)`,
        `📡 Antes deste ciclo: 7 online`,
        ``,
        `Mensagem de teste — ignorar.`,
      ].join("\n");
      const r = await sendEvolutionText({ url: evoUrl, apiKey: evoKey, instance, phone: INFRA_GROUP_JID, text: texto });
      return new Response(JSON.stringify({ ok: r.ok, status: r.status, response: r.response, group: INFRA_GROUP_JID }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    } catch (e) {
      return new Response(JSON.stringify({ error: String((e as any)?.message ?? e) }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  if (!IXC_TOKEN) {
    return new Response(JSON.stringify({ error: "DEVLEM1_API_TOKEN missing" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });



  try {
    // 1) Candidatos: NAPs com >=5 clientes ativos conhecidos
    const contagem = new Map<string, number>();
    {
      const PAGE = 1000;
      for (let from = 0; from < 200000; from += PAGE) {
        const { data, error } = await admin
          .from("clientes_ixc")
          .select("id_contrato, prefixo_nap")
          .eq("status_internet", "A")
          .not("prefixo_nap", "is", null)
          .order("id_contrato", { ascending: true })
          .range(from, from + PAGE - 1);
        if (error) { console.error("[nap-monitor] page err", error); break; }
        if (!data || data.length === 0) break;
        data.forEach((r: any) => {
          const k = String(r.prefixo_nap || "").trim();
          if (k) contagem.set(k, (contagem.get(k) ?? 0) + 1);
        });
        if (data.length < PAGE) break;
      }
    }
    const todosCandidatos = Array.from(contagem.entries())
      .filter(([, n]) => n >= MIN_ATIVOS)
      .map(([prefixo]) => prefixo);

    // 2) Estados anteriores (de TODOS, para rotacionar)
    const { data: estadosAtuais } = await admin
      .from("nap_monitor_state")
      .select("prefixo_nap, last_ativos, last_online, in_alarm, last_check_at");
    const estadoMap = new Map<string, { last_ativos: number; last_online: number; in_alarm: boolean; last_check_at: string | null }>();
    (estadosAtuais ?? []).forEach((s: any) => estadoMap.set(s.prefixo_nap, s));

    // Rotação: NAPs nunca checadas primeiro, depois as mais antigas.
    // Garante varredura completa em ~ceil(1699/250)≈7 ciclos (35 min).
    const candidatos = forcedPrefixo
      ? [forcedPrefixo]
      : todosCandidatos
        .sort((a, b) => {
          const ta = estadoMap.get(a)?.last_check_at ?? "";
          const tb = estadoMap.get(b)?.last_check_at ?? "";
          return ta.localeCompare(tb); // "" (nunca checada) vem antes
        })
        .slice(0, MAX_NAPS_POR_CICLO);


    // 3) Para cada candidato consulta IXC (com concorrência limitada)
    const novosAlarmes: Array<{ prefixo: string; ativos: number; online: number; offline: number; previo_online: number }> = [];
    const upserts: any[] = [];

    for (let i = 0; i < candidatos.length; i += CONCURRENCY) {
      const batch = candidatos.slice(i, i + CONCURRENCY);
      const results = await Promise.allSettled(batch.map(async (prefixo) => {
        const cur = await checarPrefixo(prefixo);
        const prev = estadoMap.get(prefixo);

        // Critério: previamente conhecida com >=5 ativos, agora em queda total ou crítica.
        // Queda crítica cobre NAPs como 389: maioria offline, mas alguns clientes ainda online.
        const era_estavel = prev && prev.last_ativos >= MIN_ATIVOS;
        const caiu_tudo = cur.ativos >= MIN_ATIVOS && cur.online === 0;
        const queda_critica = cur.ativos >= MIN_ATIVOS
          && cur.offline >= MIN_OFFLINE_CRITICO
          && (caiu_tudo || (cur.offline / cur.ativos) >= OFFLINE_CRITICO_RATIO);
        const novo_alarme = (forcedPrefixo === prefixo ? queda_critica : (era_estavel && queda_critica)) && !prev?.in_alarm;
        // Resolve quando não está mais em queda crítica e há ao menos 1 online.
        const resolveu = cur.online > 0 && !queda_critica;

        return { prefixo, cur, prev, novo_alarme, resolveu, queda_critica };

      }));

      for (const r of results) {
        if (r.status !== "fulfilled") continue;
        const { prefixo, cur, novo_alarme, resolveu, queda_critica } = r.value;
        const prevInAlarm = estadoMap.get(prefixo)?.in_alarm ?? false;
        const nextInAlarm = novo_alarme
          ? true
          : (prevInAlarm && queda_critica)
            ? true
            : (resolveu ? false : prevInAlarm);
        upserts.push({
          prefixo_nap: prefixo,
          last_ativos: cur.ativos,
          last_online: cur.online,
          last_offline: cur.offline,
          last_check_at: new Date().toISOString(),
          in_alarm: nextInAlarm,
          alarm_started_at: novo_alarme ? new Date().toISOString() : undefined,
        });
        if (novo_alarme) {
          novosAlarmes.push({ prefixo, ativos: cur.ativos, online: cur.online, offline: cur.offline, previo_online: r.value.prev?.last_online ?? 0 });
        }
        if (resolveu) {
          await admin
            .from("nap_monitor_alarms")
            .update({ resolvido_em: new Date().toISOString() })
            .eq("prefixo_nap", prefixo)
            .is("resolvido_em", null);
        }
      }
    }


    // 4) Upsert estados
    if (upserts.length) {
      // remove undefineds para upsert preservar valores
      const limpos = upserts.map((u) => {
        const o: any = {};
        for (const [k, v] of Object.entries(u)) if (v !== undefined) o[k] = v;
        return o;
      });
      await admin.from("nap_monitor_state").upsert(limpos, { onConflict: "prefixo_nap" });
    }

    // 5) Circuit-breaker: muitos alarmes simultâneos = provável falha de fibra primária
    //    (alarme já vem direto da OLT — não consome processamento aqui).
    const supressao = novosAlarmes.length > MAX_ALARMES_SIMULTANEOS;

    // 6) Dispara alarmes (insert + WhatsApp via Evolution para o grupo + push admins) — só se não estiver suprimido
    if (!supressao && novosAlarmes.length > 0) {
      const evoUrl = Deno.env.get("EVOLUTION_API_URL") || "";
      const evoKey = Deno.env.get("EVOLUTION_API_KEY") || "";
      const evoHint = Deno.env.get("EVOLUTION_INSTANCE") || "";
      let instance = "";
      try {
        const r = await resolveEvolutionInstance({ url: evoUrl, apiKey: evoKey, hint: evoHint });
        instance = r.instance;
      } catch (e) {
        console.error("[nap-monitor] resolveEvolutionInstance fail", e);
      }

      for (const a of novosAlarmes) {
        const titulo = a.online === 0 ? "NAP totalmente offline" : "NAP com queda crítica";
        const texto = [
          `🚨 *ALARME — ${titulo}*`,
          ``,
          `🔌 NAP: *${a.prefixo}*`,
          `👥 Clientes ativos: *${a.ativos}*`,
          `🔴 Offline agora: *${a.offline}*`,
          `🟢 Online agora: *${a.online}*`,
          `📡 Antes deste ciclo: ${a.previo_online} online`,
          ``,
          `Verificar OLT/backbone imediatamente.`,
        ].join("\n");

        let enviado = false;
        const respostas: any[] = [];
        if (instance && evoUrl && evoKey) {
          try {
            const r = await sendEvolutionText({
              url: evoUrl, apiKey: evoKey, instance,
              phone: INFRA_GROUP_JID, text: texto,
            });
            respostas.push({ dest: INFRA_GROUP_JID, ok: r.ok, status: r.status, response: r.response });
            if (r.ok) enviado = true;
          } catch (e) {
            console.error("[nap-monitor] evolution fail", e);
            respostas.push({ dest: INFRA_GROUP_JID, error: String(e) });
          }
        } else {
          respostas.push({ dest: INFRA_GROUP_JID, error: "Evolution não configurada" });
        }


        // Fallback: push para admins se WhatsApp falhar
        if (!enviado) {
          await notifyAdminsPush({
            title: `🚨 NAP ${a.prefixo}: ${a.online === 0 ? "offline" : "queda crítica"}`,
            body: `${a.offline}/${a.ativos} offline (antes ${a.previo_online} online). WhatsApp infra falhou.`,
            dedupeKey: `nap-alarm-${a.prefixo}`,
          });
        }

        await admin.from("nap_monitor_alarms").insert({
          prefixo_nap: a.prefixo,
          ativos_total: a.ativos,
          whatsapp_enviado: enviado,
          detalhes: { previo_online: a.previo_online, online: a.online, offline: a.offline, texto, respostas },
        });
      }
    } else {
      console.warn(`[nap-monitor] supressão: ${novosAlarmes.length} NAPs caíram simultaneamente (>${MAX_ALARMES_SIMULTANEOS}) — provável fibra primária, alarme delegado à OLT`);
    }


    return new Response(JSON.stringify({
      ok: true,
      forced_prefixo: forcedPrefixo || null,
      candidatos: candidatos.length,
      checados: upserts.length,
      novos_alarmes: novosAlarmes.length,
      suprimido: supressao,
      limite_simultaneos: MAX_ALARMES_SIMULTANEOS,
      alarmes: novosAlarmes,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("[nap-monitor-tick] erro", e);
    return new Response(JSON.stringify({ error: String((e as any)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
