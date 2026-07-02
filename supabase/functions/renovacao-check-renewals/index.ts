// renovacao-check-renewals
// Para cada contrato que recebeu disparo de renovação e ainda não está marcado
// como 'renovado', consulta o IXC pelo ID do contrato e verifica se a
// data_renovacao no IXC é >= data do disparo. Se sim, atualiza
// contratos_renovacao.data_renovacao_ixc / data_expiracao / data_renovacao_efetiva
// e marca status_negociacao = 'renovado'.
//
// POST body: { limit?: number (default 500) }
// Auth: service_role OU usuário admin/cobranca/comercial/supervisor.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import webpush from "npm:web-push@3.6.7";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";


const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY")!;
const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY")!;
const VAPID_SUBJECT = Deno.env.get("VAPID_SUBJECT") || "mailto:admin@k2network.com.br";
try { webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY); } catch (_) { /* noop */ }

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";

async function ixcRequest(token: string, endpoint: string, payload: Record<string, unknown>): Promise<any> {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(token)}`,
    ixcsoft: "listar",
  };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) {
    params.append(k, typeof v === "string" ? v : JSON.stringify(v));
  }
  const res = await fetch(`${IXC_BASE_URL}/${endpoint}`, { method: "POST", headers, body: params.toString() });
  const text = await res.text();
  try { return JSON.parse(text); } catch { throw new Error(`IXC ${endpoint} non-json: ${text.slice(0, 200)}`); }
}

function toDate(v: unknown): string | null {
  const t = String(v ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return null;
  if (t.startsWith("0000")) return null;
  return t;
}

function toTimestamp(v: unknown): string | null {
  const t = String(v ?? "").trim();
  if (!t || t.startsWith("0000")) return null;
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(t)) {
    return t.replace(" ", "T") + "-03:00";
  }
  return null;
}

function cleanText(v: unknown): string | null {
  const t = String(v ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return !t || t === "0" ? null : t;
}

function addYears(dateIso: string, years: number): string {
  const [y, m, d] = dateIso.split("-").map(Number);
  return new Date(Date.UTC(y + years, m - 1, d)).toISOString().slice(0, 10);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || Deno.env.get("IXC_API_TOKEN");
    if (!IXC_TOKEN) {
      return new Response(JSON.stringify({ error: "ixc_token_missing" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const isServiceRole = authHeader.includes(SERVICE_ROLE);
    const bodyPeek = await req.clone().json().catch(() => ({}));
    const isCron = bodyPeek?.source === "cron";
    if (!isServiceRole && !isCron) {
      const userClient = createClient(SUPABASE_URL, ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: { user } } = await userClient.auth.getUser();
      if (!user) {
        return new Response(JSON.stringify({ error: "unauthenticated" }), {
          status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const admin0 = createClient(SUPABASE_URL, SERVICE_ROLE);
      const { data: roles } = await admin0.from("user_roles").select("role").eq("user_id", user.id);
      const allowed = (roles ?? []).some((r: any) => ["admin", "cobranca", "comercial", "supervisor"].includes(String(r.role)));
      if (!allowed) {
        return new Response(JSON.stringify({ error: "forbidden" }), {
          status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const body = await req.json().catch(() => ({}));
    const fast = body?.mode === "full" ? false : (isCron || body?.mode === "fast");
    const limit = Math.min(Math.max(Number(body?.limit ?? (fast ? 150 : 300)), 1), 500);

    // 1) Coleta o disparo MAIS RECENTE por contrato (para ter prev_data_expiracao atualizada)
    //    apenas para contratos ainda não renovados.
    const { data: outreachRows, error: outErr } = await admin
      .from("renovacao_outreach")
      .select("renovacao_id, sent_at, contratos_renovacao!inner(ixc_contrato_id, status_negociacao, cliente_telefone, data_expiracao)")
      .not("renovacao_id", "is", null)
      .neq("contratos_renovacao.status_negociacao", "renovado")
      .order("sent_at", { ascending: false })
      .limit(20000);
    if (outErr) throw outErr;

    // Mantém 1 entrada por contrato (a mais recente, já que ordenamos desc).
    // Não filtra mais por inbound recente — assinaturas não exigem resposta
    // no WhatsApp, então o cron precisa checar o IXC de todos os disparos ativos.
    const firstSentByRenovId = new Map<string, { sent_at: string; ixc_contrato_id: string; prev_data_expiracao: string | null }>();
    for (const r of (outreachRows ?? []) as any[]) {
      const rid = r.renovacao_id as string;
      const ixcId = r.contratos_renovacao?.ixc_contrato_id as string | undefined;
      const prevExp = r.contratos_renovacao?.data_expiracao ?? null;
      if (!ixcId) continue;
      if (firstSentByRenovId.has(rid)) continue;
      firstSentByRenovId.set(rid, { sent_at: r.sent_at, ixc_contrato_id: ixcId, prev_data_expiracao: prevExp });
    }

    const candidates = Array.from(firstSentByRenovId.entries())
      .slice(0, limit)
      .map(([renovId, v]) => ({ renovId, ...v }));



    if (candidates.length === 0) {
      return new Response(JSON.stringify({ ok: true, checked: 0, renovados: 0, message: "sem candidatos" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 2) Consulta IXC contrato a contrato (oper "I" com lista grande retorna HTML de erro).
    // Concorrência limitada para não estourar o IXC.
    const ixcDataById = new Map<string, any>();
    const CONCURRENCY = 5;
    let idx = 0;
    async function worker() {
      while (idx < candidates.length) {
        const my = idx++;
        const c = candidates[my];
        try {
          const json = await ixcRequest(IXC_TOKEN, "cliente_contrato", {
            qtype: "cliente_contrato.id",
            query: c.ixc_contrato_id,
            oper: "=",
            page: "1",
            rp: "1",
            sortname: "cliente_contrato.id",
            sortorder: "asc",
          });
          const regs: any[] = Array.isArray(json?.registros) ? json.registros : [];
          if (regs[0]) ixcDataById.set(String(regs[0].id), regs[0]);
        } catch (err) {
          console.error(`[renovacao-check-renewals] ixc fail id=${c.ixc_contrato_id}:`, (err as any)?.message || err);
        }
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));


    // 3) Para cada candidato, compara data_renovacao do IXC com sent_at
    let renovados = 0;
    let atualizados = 0;
    const renovadosIds: string[] = [];
    const updates: Array<Promise<any>> = [];

    for (const cand of candidates) {
      const ixcRec = ixcDataById.get(cand.ixc_contrato_id);
      if (!ixcRec) continue;
      const dataRenovIxc = toDate(ixcRec.data_renovacao);
      const dataExp = toDate(ixcRec.data_expiracao);
      const dataAtiv = toDate(ixcRec.data_ativacao);
      const ultAtu = toTimestamp(ixcRec.ultima_atualizacao);
      const statusContrato = cleanText(ixcRec.status);
      const statusInternet = cleanText(ixcRec.status_internet);
      const sentDate = cand.sent_at.slice(0, 10);
      // Data de hoje em America/Sao_Paulo (TZ do IXC)
      const todaySP = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);

      // Assinou = data_expiracao do IXC AVANÇOU em relação à última conhecida.
      // (data_renovacao não serve: a função prepare-contract já a seta como hoje
      // antes do cliente assinar, gerando falso positivo.)
      const prevExp = cand.prev_data_expiracao;
      // Só considera renovação fresca: data_expiracao AVANÇOU E é >= hoje.
      // Expirações no passado (mesmo que "avancem" vs prev NULL) não contam —
      // isso poluía a base marcando contratos vencidos como renovado.
      const expAdvanced = !!(dataExp && (!prevExp || dataExp > prevExp));
      const expRenovada = !!(dataRenovIxc && dataExp && dataExp >= addYears(dataRenovIxc, 1));
      const renovouHoje = !!(dataExp && dataExp >= todaySP);
      const renovacaoConfirmada = renovouHoje && (expAdvanced || (statusInternet === "A" && expRenovada));
      if (renovacaoConfirmada) {
        renovados += 1;
        renovadosIds.push(cand.renovId);
        updates.push(
          admin.from("contratos_renovacao")
            .update({
              data_renovacao_ixc: dataRenovIxc,
              data_expiracao: dataExp,
              data_ativacao: dataAtiv,
              status_contrato: statusContrato,
              status_internet: statusInternet,
              data_renovacao_efetiva: dataRenovIxc,
              status_negociacao: "renovado",
              ixc_ultima_atualizacao: ultAtu,
              synced_at: new Date().toISOString(),
            })
            .eq("id", cand.renovId)
            .then(() => { atualizados += 1; }),
        );
      } else if (dataRenovIxc || dataExp) {
        // Mesmo sem renovar, atualiza os campos vindos do IXC p/ manter base fresca
        updates.push(
          admin.from("contratos_renovacao")
            .update({
              data_renovacao_ixc: dataRenovIxc,
              data_expiracao: dataExp,
              data_ativacao: dataAtiv,
              status_contrato: statusContrato,
              status_internet: statusInternet,
              ixc_ultima_atualizacao: ultAtu,
              synced_at: new Date().toISOString(),
            })
            .eq("id", cand.renovId),
        );
      }
    }

    await Promise.all(updates);

    // Notifica admins via push para cada cliente que assinou (renovou)
    let pushSent = 0;
    if (renovadosIds.length > 0 && VAPID_PUBLIC_KEY && VAPID_PRIVATE_KEY) {
      try {
        const { data: renovDetails } = await admin
          .from("contratos_renovacao")
          .select("id, cliente_nome, cliente_telefone, plano_nome, ixc_contrato_id")
          .in("id", renovadosIds);

        // Handoff automático: migra conversa Renov_IA → Renovação humana
        // Como o contrato já foi preparado (plano 98 + modelo 9) ANTES da assinatura
        // via renovacao-ixc-prepare-contract, a Cecília já avisa o cliente que
        // tudo está liberado e pede para o humano apenas conferir.
        const creds = getCloudCredentials();
        let handoffCount = 0;
        let clientNotified = 0;
        for (const r of (renovDetails ?? []) as any[]) {
          const phoneDigits = String(r.cliente_telefone ?? "").replace(/\D/g, "");
          if (!phoneDigits) continue;
          // Variantes de telefone (com/sem 55) — DB às vezes salva sem DDI.
          const phoneVariants = Array.from(new Set([
            phoneDigits,
            phoneDigits.startsWith("55") ? phoneDigits.slice(2) : `55${phoneDigits}`,
          ]));
          const phone = phoneDigits.startsWith("55") ? phoneDigits : `55${phoneDigits}`;
          const { data: conv } = await admin
            .from("whatsapp_conversations")
            .select("id, queue_key, status")
            .in("phone", phoneVariants)
            .order("last_message_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          if (!conv?.id) continue;
          // Sempre migra para a fila de Renovação humana — mesmo se a conversa
          // estiver encerrada ou em outra fila — para garantir double-check.
          // Idempotente: se já está em 'renovacao' e aberta, só pula.
          const jaNaRenovacao = conv.queue_key === "renovacao" && conv.status === "open";
          if (!jaNaRenovacao) {
            // 1) Cecília confirma ao cliente que tudo está pronto
            const primeiroNome = (r.cliente_nome || "tudo bem").toString().split(" ")[0];
            const msgCliente = `✅ ${primeiroNome}, tudo certo por aqui! Seu upgrade já foi confirmado e a nova velocidade *já está liberada*. 🚀\n\n💡 Se notar que a velocidade não subiu, basta *desligar o roteador da tomada por 30 segundos e religar* — ele assume as novas configurações na hora.\n\nQualquer coisa é só me chamar. Obrigada pela confiança! 💙`;
            if (creds) {
              try {
                const sendRes = await sendText({ creds, phone, text: msgCliente });
                if (sendRes.ok) {
                  await admin.from("whatsapp_messages").insert({
                    conversation_id: conv.id, role: "assistant", content: msgCliente,
                    wa_message_id: sendRes.messageId ?? null,
                    metadata: { kind: "renovacao_ai_confirma_upgrade", persona: "cecilia" },
                  });
                  clientNotified += 1;
                }
              } catch (err) {
                console.warn("[renovacao-check-renewals] notify client falhou", err);
              }
            }

            // 2) Transfere pra fila de Renovação para double-check humano
            await admin.from("whatsapp_conversations").update({
              queue_key: "renovacao",
              human_handoff: true,
              assigned_to: null,
              assigned_at: null,
              status: "open",
              last_message_at: new Date().toISOString(),
            }).eq("id", conv.id);
            await admin.from("whatsapp_messages").insert({
              conversation_id: conv.id,
              role: "system",
              direction: "internal",
              content: `🔎 **Double-check renovação**\nCliente assinou no portal e o contrato ${r.ixc_contrato_id} já foi preparado pela Cecília (plano novo + modelo + data de hoje).\nA Cecília já notificou o cliente que a nova velocidade está liberada.\nFavor conferir no IXC se está tudo certo e encerrar o atendimento.`,
              status: "sent",
              metadata: { kind: "renovacao_assinado_doublecheck", ixc_contrato_id: r.ixc_contrato_id, plano_atual: r.plano_nome },
            });
            handoffCount += 1;
          }
        }
        console.log(`[renovacao-check-renewals] handoff Renov_IA→Renovação: ${handoffCount} | cliente_notificado: ${clientNotified}`);



        const { data: adminRoles } = await admin
          .from("user_roles")
          .select("user_id")
          .eq("role", "admin");
        const adminIds = Array.from(new Set((adminRoles ?? []).map((r: any) => r.user_id)));

        let subs: any[] = [];
        if (adminIds.length > 0) {
          // Ordena por updated_at desc para pegar o endpoint mais recente por usuário.
          const { data: subRows } = await admin
            .from("push_subscriptions")
            .select("endpoint, p256dh, auth, user_id, updated_at")
            .in("user_id", adminIds)
            .order("updated_at", { ascending: false });
          // Dedup: 1 push por admin (dispositivo mais recente), evitando flood
          // quando o usuário tem múltiplos navegadores/celulares registrados.
          const seenUsers = new Set<string>();
          subs = (subRows ?? []).filter((s: any) => {
            if (seenUsers.has(s.user_id)) return false;
            seenUsers.add(s.user_id);
            return true;
          });
        }

        // Push AGREGADO: 1 notificação por admin por ciclo, resumindo N assinaturas.
        // Evita flood — antes disparava 1 push por cliente × cada admin.
        const stale: string[] = [];
        const detalhes = (renovDetails ?? []) as any[];
        const total = detalhes.length;
        let title: string;
        let body: string;
        if (total === 1) {
          const r = detalhes[0];
          const nome = (r.cliente_nome || "Cliente").toString().split(" ").slice(0, 3).join(" ");
          const plano = r.plano_nome ? ` (plano atual: ${r.plano_nome})` : "";
          title = "✍️ Contrato assinado — alterar plano";
          body = `${nome} assinou a renovação${plano}. Atualize o plano no IXC (contrato ${r.ixc_contrato_id}).`;
        } else {
          const primeiros = detalhes.slice(0, 3)
            .map((r) => (r.cliente_nome || "Cliente").toString().split(" ")[0])
            .join(", ");
          const resto = total > 3 ? ` +${total - 3}` : "";
          title = `✍️ ${total} contratos assinados`;
          body = `${primeiros}${resto} renovaram. Confira em Renovação para o double-check.`;
        }
        const payload = JSON.stringify({
          title, body,
          level: "alto",
          url: "/crm?tab=renovacao",
          tag: "renov-assinado-batch",
        });
        await Promise.all(subs.map(async (s) => {
          try {
            await webpush.sendNotification(
              { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
              payload,
            );
            pushSent += 1;
          } catch (err: any) {
            if (err?.statusCode === 404 || err?.statusCode === 410) stale.push(s.endpoint);
            else console.warn("[renovacao-check-renewals] webpush", err?.statusCode, err?.body);
          }
        }));
        if (stale.length) await admin.from("push_subscriptions").delete().in("endpoint", stale);
      } catch (err) {
        console.warn("[renovacao-check-renewals] notify admins falhou", err);
      }
    }


    return new Response(JSON.stringify({
      ok: true,
      checked: candidates.length,
      ixc_returned: ixcDataById.size,
      renovados,
      atualizados,
      push_sent: pushSent,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });

  } catch (e: any) {
    console.error("[renovacao-check-renewals] error:", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
