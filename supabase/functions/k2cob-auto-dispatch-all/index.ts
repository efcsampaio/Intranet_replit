// k2cob-auto-dispatch-all: cron de auto-disparo K2Cob.
// Roda a cada 15min; respeita config em k2cob_auto_dispatch_config
// (enabled + janela horária + caps por bucket). Itera os buckets na ordem de
// urgência e dispara N templates Cloud API por bucket usando a mesma lógica
// de k2cob-batch-dispatch (dedup, blacklist, retenção final, persistência).

import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import {
  getCloudCredentials,
  sendTemplate,
  renderTemplatePreview,
  firstName,
  formatDateBR,
} from "../_shared/whatsapp-cloud.ts";
import { botDispatchGuard } from "../_shared/business-hours.ts";
import {
  loadBlacklist,
  loadOptouts,
  loadRetencaoFinalProtegidos,
  normalizeBlacklistPhone,
} from "../_shared/blacklist.ts";
import { prepareAndCachePix } from "../_shared/ixc-pix.ts";
import { adminLogin } from "../_shared/ixc-session.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type BucketKey =
  | "atr_ate_7"
  | "atr_7_10"
  | "bloq_ate_10"
  | "bloq_11_20"
  | "bloq_21_30"
  | "bloq_31_60"
  | "bloq_mais_60";

const BUCKET_ORDER: BucketKey[] = [
  "atr_ate_7",
  "atr_7_10",
  "bloq_ate_10",
  "bloq_11_20",
  "bloq_21_30",
  "bloq_31_60",
  "bloq_mais_60",
];

const BUCKET_RULES: Record<
  BucketKey,
  { status: "em_atraso" | "bloqueio_auto"; min?: number; max?: number; defaultTemplate?: string }
> = {
  // Card "Em atraso · até 5 dias": só k2cob_lembrete_suave_d2, disparado EXATAMENTE em D+1.
  atr_ate_7:    { status: "em_atraso",     min: 1,  max: 5 },
  // Card "Em atraso · 6 dias (Pré bloqueio)": k2cob_aviso_corte_d6, 1 dia útil antes do bloqueio.
  // Range 6..8 acomoda quando o bloqueio é adiado por fim de semana (picker decide o dia exato).
  atr_7_10:     { status: "em_atraso",     min: 6,  max: 8 },
  // Card "Bloqueio automático · 7 a 10 dias": k2cob_corte_d7 no dia do bloqueio.
  bloq_ate_10:  { status: "bloqueio_auto", max: 40, defaultTemplate: "k2cob_corte_d7" },
  bloq_11_20:   { status: "bloqueio_auto", min: 41, max: 50, defaultTemplate: "k2cob_reengajamento_d11" },
  bloq_21_30:   { status: "bloqueio_auto", min: 51, max: 60, defaultTemplate: "k2cob_retencao_d21" },
  bloq_31_60:   { status: "bloqueio_auto", min: 61, max: 90 },
  bloq_mais_60: { status: "bloqueio_auto", min: 91 },
};

const ALLOWED_TEMPLATES = new Set([
  "k2cob_lembrete_suave_d2",
  "k2cob_aviso_corte_d6",
  "k2cob_corte_d7",
  "k2cob_reengajamento_d11",
  "k2cob_retencao_d21",
  "k2cob_retencao_d31_novo",
  "k2cob_perdao_d31_fiel",
  "k2cob_retencao_d61_novo",
  "k2cob_perdao_d61_fiel",
]);

const TENURE_NOVO_DIAS = 365;

function isNovoCliente(dataAtivacao: string | null | undefined): boolean {
  if (!dataAtivacao) return true;
  const ativ = new Date(String(dataAtivacao));
  if (Number.isNaN(ativ.getTime())) return true;
  const diasCasa = (Date.now() - ativ.getTime()) / (1000 * 60 * 60 * 24);
  return diasCasa <= TENURE_NOVO_DIAS;
}

// --- Calendário em America/Sao_Paulo ------------------------------------------
function todayInSaoPaulo(): Date {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric", month: "2-digit", day: "2-digit",
  });
  const [y, m, d] = fmt.format(new Date()).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}
function addDaysUTC(d: Date, n: number): Date {
  const r = new Date(d); r.setUTCDate(r.getUTCDate() + n); return r;
}
function dowUTC(d: Date): number { return d.getUTCDay(); } // 0=dom..6=sáb
function sameYMD(a: Date, b: Date): boolean {
  return a.getUTCFullYear() === b.getUTCFullYear()
    && a.getUTCMonth() === b.getUTCMonth()
    && a.getUTCDate() === b.getUTCDate();
}
function parseVencimento(v: string | null | undefined): Date | null {
  if (!v) return null;
  const s = String(v).slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
}

/**
 * Regra atr_ate_7 (regras do negócio — atualizada 08/07):
 *  Só existem DOIS disparos nesse bucket. Qualquer outro dia dentro de D+1..D+7
 *  fica em silêncio (sem fallback), a pedido do time de cobrança.
 *
 *  - k2cob_lembrete_suave_d2 (bucket atr_ate_7): enviar EXATAMENTE em D+1 do vencimento.
 *  - k2cob_aviso_corte_d6 (bucket atr_7_10): enviar EXATAMENTE 1 dia útil antes do bloqueio.
 *      Bloqueio no IXC: D+7 do vencimento; se cair sáb/dom, o IXC posterga
 *      para o próximo dia útil. Aviso = bloqueio - 1; se aviso cair em
 *      domingo, antecipa para sábado (WhatsApp continua ativo no sábado).
 */
function pickLembreteD2(vencimento: string | null | undefined, today: Date): string | null {
  const venc = parseVencimento(vencimento);
  if (!venc) return null;
  const dias = Math.floor((today.getTime() - venc.getTime()) / 86400000);
  if (dias === 1) return "k2cob_lembrete_suave_d2";
  return null;
}

function pickAvisoCorteD6(vencimento: string | null | undefined, today: Date): string | null {
  const venc = parseVencimento(vencimento);
  if (!venc) return null;
  // Bloqueio efetivo: D+7 do vencimento, adiado para segunda se cair no fim de semana.
  let block = addDaysUTC(venc, 7);
  while (dowUTC(block) === 0 || dowUTC(block) === 6) block = addDaysUTC(block, 1);
  // Aviso: 1 dia antes do bloqueio; se cair em domingo, antecipa para sábado.
  let notice = addDaysUTC(block, -1);
  if (dowUTC(notice) === 0) notice = addDaysUTC(notice, -1);
  if (sameYMD(today, notice)) return "k2cob_aviso_corte_d6";
  return null;
}

function pickTemplate(
  bucket: BucketKey,
  _dias: number,
  dataAtivacao: string | null | undefined,
  vencimento: string | null | undefined,
  today: Date,
): string | null {
  if (bucket === "atr_ate_7") return pickLembreteD2(vencimento, today);
  if (bucket === "atr_7_10") return pickAvisoCorteD6(vencimento, today);
  // 61+ dias sempre usa o template d61 — o d31 falava "há mais de um mês" e
  // era enviado erroneamente para clientes com 2 meses reais em aberto.
  if (bucket === "bloq_31_60") return isNovoCliente(dataAtivacao) ? "k2cob_retencao_d61_novo" : "k2cob_perdao_d61_fiel";
  if (bucket === "bloq_mais_60") return isNovoCliente(dataAtivacao) ? "k2cob_retencao_d61_novo" : "k2cob_perdao_d61_fiel";
  return BUCKET_RULES[bucket].defaultTemplate ?? null;
}

function brl(v: number | string | null | undefined): string {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(",", "."));
  if (!Number.isFinite(n)) return "0,00";
  return n.toFixed(2).replace(".", ",");
}

// Janela BR: usa Intl com TZ America/Sao_Paulo. weekday: 1=Mon..7=Sun.
function nowInSaoPaulo(): { hour: number; weekday: number } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    hour: "numeric", hour12: false, weekday: "short",
  });
  const parts = fmt.formatToParts(new Date());
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const wd = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const map: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  return { hour, weekday: map[wd] ?? 1 };
}

async function dispatchBucket(
  admin: SupabaseClient,
  creds: ReturnType<typeof getCloudCredentials>,
  bucket: BucketKey,
  limit: number,
  cooldownDays: number,
  forceTemplate?: string,
  ixcSessionCookie?: string,
): Promise<{ sent: number; skipped: number; errors: number }> {
  if (!creds || limit <= 0) return { sent: 0, skipped: 0, errors: 0 };
  const rule = BUCKET_RULES[bucket];

  // Cooldown: só pula contratos disparados nesse bucket nos últimos N dias.
  // IMPORTANTE: PostgREST corta `.select()` em 1000 linhas. Buckets de alto
  // volume (ex.: atr_ate_7 chega a 2k disparos/3 dias) precisam paginar OU
  // o Set fica incompleto e o cron reenvia template no dia seguinte para o
  // mesmo contrato. Já aconteceu (ver JOSE CLAILSON / contrato 10486).
  const cutoff = new Date(Date.now() - cooldownDays * 24 * 60 * 60 * 1000).toISOString();
  const [bl, rf, optouts] = await Promise.all([
    loadBlacklist(admin),
    loadRetencaoFinalProtegidos(admin),
    loadOptouts(admin),
  ]);
  // Cooldown agora é por (contrato, template_name): assim o mesmo contrato no
  // bucket atr_ate_7 pode receber lembrete_d2 em D+1 E aviso_d6 em D+6 sem
  // colidir. Para buckets de template único, o efeito prático é o mesmo de antes.
  const recentSentByTemplate = new Map<string, Set<string>>();
  {
    const PAGE = 1000;
    let from = 0;
    while (true) {
      const { data, error } = await admin
        .from("k2cob_outreach")
        .select("ixc_contract_id, template_name")
        .eq("bucket_key", bucket)
        .gte("sent_at", cutoff)
        .range(from, from + PAGE - 1);
      if (error) {
        console.error(`[auto-dispatch][${bucket}] cooldown query error:`, error.message);
        break;
      }
      const rows = (data ?? []) as any[];
      for (const r of rows) {
        const tpl = String(r.template_name ?? "__legacy__");
        if (!recentSentByTemplate.has(tpl)) recentSentByTemplate.set(tpl, new Set());
        recentSentByTemplate.get(tpl)!.add(String(r.ixc_contract_id));
      }
      if (rows.length < PAGE) break;
      from += PAGE;
    }
  }
  const legacyAll = recentSentByTemplate.get("__legacy__") ?? new Set<string>();
  console.log(`[auto-dispatch][${bucket}] cooldown templates:`, Array.from(recentSentByTemplate.keys()).map((k) => `${k}:${recentSentByTemplate.get(k)!.size}`).join(", "));


  let sent = 0, skipped = 0, errors = 0;
  const PAGE = Math.max(50, limit * 3);
  let offset = 0;
  // Pagina alvos até preencher o limite ou esgotar a base.
  // Ordena pelos mais antigos em atraso primeiro, mas continua descendo a fila.
  const today = todayInSaoPaulo();

  outer: while (sent < limit) {
    let query = admin
      .from("k2cob_contratos_alvo")
      .select("id, client_name, phone, valor_em_aberto, vencimento_mais_antigo, ixc_client_id, ixc_contract_id, status_label, dias_atraso, data_ativacao")
      .eq("status_label", rule.status)
      .gt("valor_em_aberto", 0)
      .not("vencimento_mais_antigo", "is", null)
      .order("dias_atraso", { ascending: false })
      .range(offset, offset + PAGE - 1);
    if (rule.min !== undefined) query = query.gte("dias_atraso", rule.min);
    if (rule.max !== undefined) query = query.lte("dias_atraso", rule.max);

    const { data: candidates, error } = await query;
    if (error) {
      console.error(`[auto-dispatch][${bucket}] query error:`, error.message);
      return { sent, skipped, errors: errors + 1 };
    }
    if (!candidates || candidates.length === 0) break;

    for (const alvo of candidates as any[]) {
      if (sent >= limit) break outer;
      const contractId = String(alvo.ixc_contract_id ?? "");
      const rawPhone = String(alvo.phone ?? "").replace(/\D/g, "");
      const phoneE164 = normalizeBlacklistPhone(rawPhone);
      if (!rawPhone) { skipped++; continue; }
      if (bl.has({ phone: phoneE164, clientId: alvo.ixc_client_id, contractId })) { skipped++; continue; }
      if (rf.has({ phone: phoneE164, clientId: alvo.ixc_client_id, contractId })) { skipped++; continue; }
      if (phoneE164 && optouts.has(phoneE164)) { skipped++; continue; }


      const templateName = pickTemplate(
        bucket,
        Number(alvo.dias_atraso ?? 0),
        alvo.data_ativacao,
        alvo.vencimento_mais_antigo as unknown as string,
        today,
      );
      if (!templateName || !ALLOWED_TEMPLATES.has(templateName)) { skipped++; continue; }
      if (forceTemplate && templateName !== forceTemplate) { skipped++; continue; }


      // Cooldown por template (com fallback para registros legados sem template_name).
      const sentThisTpl = recentSentByTemplate.get(templateName) ?? new Set<string>();
      if (sentThisTpl.has(contractId) || legacyAll.has(contractId)) { skipped++; continue; }

      const phone = phoneE164.startsWith("55") ? phoneE164 : `55${phoneE164}`;
      const vars = [
        firstName(alvo.client_name),
        brl(alvo.valor_em_aberto),
        formatDateBR(alvo.vencimento_mais_antigo as unknown as string),
      ];

      const result = await sendTemplate({
        creds, phone, templateName, language: "pt_BR", variables: vars,
      });
      if (!result.ok) {
        errors++;
        console.warn(`[auto-dispatch][${bucket}] send failed:`, result.error);
        continue;
      }
      sent++;
      const preview = renderTemplatePreview(templateName, vars);

      // Fluxo único: toda conversa nasce 'encerrada' aqui. Só vira
      // 'aguardando_pagamento' (com pilot tracking) quando o cliente
      // efetivamente clicar em "Quero receber o PIX" — feito no webhook.
      try {
        let conversationId: string | null = null;
        const { data: existing } = await admin
          .from("k2cob_conversations")
          .select("id").eq("phone", phone).neq("status", "encerrada")
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(1).maybeSingle();
        if (existing?.id) conversationId = (existing as any).id;
        else {
          const insertPayload: Record<string, unknown> = {
            phone, ixc_client_id: alvo.ixc_client_id ?? null, ixc_contract_id: contractId,
            client_name: alvo.client_name ?? null,
            status: "encerrada",
            last_message_at: new Date().toISOString(),
            unread_count: 0,
            origem: "disparo_template_auto",
          };
          const { data: created } = await admin
            .from("k2cob_conversations")
            .insert(insertPayload)
            .select("id").maybeSingle();
          conversationId = (created as any)?.id ?? null;
          if (conversationId) {
            await admin.rpc("k2cob_import_history", {
              _conversation_id: conversationId, _phone: phone,
              _origin: "template_dispatch", _days: 7,
            }).then(() => {}, () => {});
          }
        }

        let messageId: string | null = null;
        if (conversationId) {
          const { data: ins } = await admin.from("k2cob_messages").insert({
            conversation_id: conversationId,
            direction: "outbound",
            body: preview || `[template:${templateName}]`,
            wa_message_id: result.messageId ?? null,
            wa_status: "sent",
          }).select("id").maybeSingle();
          messageId = (ins as any)?.id ?? null;
          await admin.from("k2cob_conversations")
            .update({ last_message_at: new Date().toISOString() })
            .eq("id", conversationId);
        }

        const { error: outreachErr } = await admin.from("k2cob_outreach").insert({
          ixc_contract_id: contractId,
          ixc_client_id: String(alvo.ixc_client_id ?? ""),
          conversation_id: conversationId,
          message_id: messageId,
          wa_message_id: result.messageId ?? null,
          bucket_key: bucket,
          template_name: templateName,
          status_label_at_send: alvo.status_label,
          dias_atraso_at_send: Number(alvo.dias_atraso ?? 0),
        });
        if (outreachErr) {
          // Unique-violation = corrida com outro disparo no mesmo dia/bucket.
          // Loga e segue (a mensagem já foi enviada uma vez).
          console.warn(`[auto-dispatch][${bucket}] outreach insert error:`, outreachErr.message);
        }

        if (!recentSentByTemplate.has(templateName)) recentSentByTemplate.set(templateName, new Set());
        recentSentByTemplate.get(templateName)!.add(contractId);

        // Pré-gera PIX (copia-e-cola) no IXC e cacheia em k2cob_contratos_alvo
        // para que, quando o cliente clicar em "Quero receber o PIX", o bot
        // responda na hora sem precisar acionar a equipe.
        // IMPORTANTE: serializado (await) e reusando o mesmo cookie de sessão
        // admin — o IXC só aceita 1 sessão ativa por usuário, então logins
        // paralelos derrubam uns aos outros ("Sua sessão foi finalizada").
        const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || "";
        if (IXC_TOKEN) {
          try {
            await prepareAndCachePix(admin, {
              apiToken: IXC_TOKEN,
              alvoId: String(alvo.id),
              contractId,
              sessionCookie: ixcSessionCookie,
            });
          } catch (e) {
            console.warn(`[auto-dispatch][${bucket}] prepare pix failed:`, String(e));
          }
        }
      } catch (e) {
        console.warn(`[auto-dispatch][${bucket}] persist failed:`, String(e));
      }
    }

    if (candidates.length < PAGE) break;
    offset += PAGE;
  }

  return { sent, skipped, errors };
}


// (PILOT removido daqui — agora vive no whatsapp-webhook, baseado no clique
// real do cliente em "Quero receber o PIX". Veja constante PILOT_TOTAL lá.)



Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const body = await req.json().catch(() => ({} as any));
    const force = Boolean(body?.force);

    const _botGuard = botDispatchGuard(body, corsHeaders);
    if (_botGuard) return _botGuard;


    const { data: cfg } = await admin
      .from("k2cob_auto_dispatch_config")
      .select("*").limit(1).maybeSingle();

    if (!cfg) {
      return new Response(JSON.stringify({ ok: false, error: "no_config" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!cfg.enabled && !force) {
      return new Response(JSON.stringify({ ok: true, skipped: "disabled" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!force) {
      const { hour, weekday } = nowInSaoPaulo();
      const weekdays: number[] = cfg.weekdays ?? [1, 2, 3, 4, 5];
      const hs = Number(cfg.hour_start ?? 9);
      const he = Number(cfg.hour_end ?? 17);
      if (!weekdays.includes(weekday) || hour < hs || hour >= he) {
        return new Response(JSON.stringify({ ok: true, skipped: "outside_window", hour, weekday }), {
          status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const creds = getCloudCredentials();
    if (!creds) {
      return new Response(JSON.stringify({ ok: false, error: "whatsapp_cloud_not_configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const perRound: Record<string, number> = cfg.per_round ?? {};
    const cooldownDays = Math.max(0, Number(cfg.cooldown_days ?? 3));
    const summary: Record<string, any> = {};
    let totalSent = 0, totalSkipped = 0, totalErrors = 0;

    // aviso_corte_d6 agora vive no bucket atr_7_10 (card "6 dias · Pré bloqueio"),
    // então cada bucket usa seu próprio cap sem compartilhar limite.
    for (const bucket of BUCKET_ORDER) {
    // Login admin IXC UMA VEZ por execução — evita que múltiplos logins
    // paralelos derrubem uns aos outros (IXC só aceita 1 sessão por user).
    let ixcSessionCookie: string | undefined;
    try {
      const ixcUser = Deno.env.get("IXC_ADMIN_USERNAME") || "";
      const ixcPass = Deno.env.get("IXC_ADMIN_PASSWORD") || "";
      if (ixcUser && ixcPass) {
        const login = await adminLogin(ixcUser, ixcPass);
        if (login.ok) ixcSessionCookie = login.cookie;
        else console.warn("[auto-dispatch] ixc admin login falhou:", login.error);
      }
    } catch (e) {
      console.warn("[auto-dispatch] ixc admin login exception:", String(e));
    }

    // aviso_corte_d6 agora vive no bucket atr_7_10 (card "6 dias · Pré bloqueio"),
    // então cada bucket usa seu próprio cap sem compartilhar limite.
    for (const bucket of BUCKET_ORDER) {
      const limit = Math.max(0, Math.min(50, Number(perRound[bucket] ?? 0)));
      if (limit === 0) {
        summary[bucket] = { sent: 0, skipped: 0, errors: 0, limit: 0 };
        continue;
      }
      const r = await dispatchBucket(admin, creds, bucket, limit, cooldownDays, undefined, ixcSessionCookie);
      summary[bucket] = { ...r, limit };
      totalSent += r.sent; totalSkipped += r.skipped; totalErrors += r.errors;
    }


    await admin.from("k2cob_auto_dispatch_config").update({
      last_run_at: new Date().toISOString(),
      last_run_summary: {
        totalSent, totalSkipped, totalErrors,
        buckets: summary, at: new Date().toISOString(),
      },
    }).eq("id", cfg.id);

    return new Response(JSON.stringify({
      ok: true, totalSent, totalSkipped, totalErrors, buckets: summary,
    }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("[k2cob-auto-dispatch-all] error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
