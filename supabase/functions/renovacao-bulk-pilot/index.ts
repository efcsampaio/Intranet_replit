// renovacao-bulk-pilot: dispara N mensagens de renovação para um grupo de
// planos (ex.: "200 MEGAS") como piloto. Sorteia aleatoriamente entre
// candidatos elegíveis (pendentes, com telefone, ainda não disparados hoje).
// Processa em background (EdgeRuntime.waitUntil) e retorna imediatamente.
// Persona Cecilia, mesmas credenciais Meta Cloud do envio individual.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendTemplate, sanitizePhone } from "../_shared/whatsapp-cloud.ts";
import { checkOutboundAndLog as checkOutbound, logOutbound } from "../_shared/outbound-guard.ts";
import { notifyAdminsPush } from "../_shared/notify-admins-push.ts";
import { botDispatchGuard } from "../_shared/business-hours.ts";
import { extractMegaAtual } from "../_shared/renovacao-plano-map.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";

async function ixcRequest(apiToken: string, endpoint: string, payload: Record<string, unknown>) {
  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
    Authorization: `Basic ${btoa(apiToken)}`,
    ixcsoft: "listar",
  };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) params.append(k, String(v));
  const res = await fetch(`${IXC_BASE_URL}/${endpoint}`, { method: "POST", headers, body: params.toString() });
  const text = await res.text();
  try { return JSON.parse(text); } catch { return null; }
}

function onlyDigits(s: unknown): string {
  return String(s ?? "").replace(/\D/g, "");
}

async function enrichPhoneFromIxc(admin: any, ixcToken: string, row: any): Promise<string | null> {
  if (!ixcToken || !row.ixc_cliente_id) return null;
  try {
    const r = await ixcRequest(ixcToken, "cliente", {
      qtype: "cliente.id", query: String(row.ixc_cliente_id), oper: "=", page: "1", rp: "1",
    });
    const rec = Array.isArray(r?.registros) ? r.registros[0] : null;
    if (!rec) return null;
    const phone = onlyDigits(rec.telefone_celular) || onlyDigits(rec.whatsapp) || onlyDigits(rec.fone) || onlyDigits(rec.telefone_primario);
    if (phone && phone.length >= 10) {
      await admin.from("contratos_renovacao").update({ cliente_telefone: phone }).eq("id", row.id);
      return phone;
    }
  } catch (e) {
    console.warn("[bulk-pilot] enrich fail", row.id, e);
  }
  return null;
}

// Verifica no IXC (live) se o contrato ainda está ATIVO/NÃO BLOQUEADO.
// Retorna { ok: true } se pode disparar; { ok: false, reason } se deve pular.
// Também espelha a mudança no registro local (marca como 'perdido' quando não elegível).
async function verifyContractActiveLive(admin: any, ixcToken: string, row: any): Promise<{ ok: boolean; reason?: string; status?: string; statusInternet?: string }> {
  if (!ixcToken || !row.ixc_contrato_id) return { ok: true }; // sem como verificar → segue
  try {
    const r = await ixcRequest(ixcToken, "cliente_contrato", {
      qtype: "cliente_contrato.id", query: String(row.ixc_contrato_id), oper: "=", page: "1", rp: "1",
    });
    const rec = Array.isArray(r?.registros) ? r.registros[0] : null;
    if (!rec) return { ok: false, reason: "contrato_nao_encontrado" };
    const status = String(rec.status ?? "").trim().toUpperCase();
    const statusInternet = String(rec.status_internet ?? "").trim().toUpperCase();
    const isActive = status === "A" && statusInternet === "A";
    if (!isActive) {
      // Espelha estado real localmente para não voltar a ser candidato
      await admin.from("contratos_renovacao").update({
        status_contrato: status || null,
        status_internet: statusInternet || null,
        status_negociacao: "perdido",
        observacoes: `Descartado do mailing: contrato ${status}/${statusInternet} no IXC em ${new Date().toISOString().slice(0,10)}`,
        ixc_ultima_atualizacao: new Date().toISOString(),
      }).eq("id", row.id);
      return { ok: false, reason: `ixc_status_${status || "?"}_${statusInternet || "?"}`, status, statusInternet };
    }
    return { ok: true, status, statusInternet };
  } catch (e) {
    console.warn("[bulk-pilot] verifyContractActiveLive fail", row.ixc_contrato_id, e);
    return { ok: true }; // não bloqueia por falha de rede
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function defaultMessage(nome: string | null, plano: string | null, dias: number | null): string {
  const first = (nome || "").split(" ")[0] || "tudo bem";
  const planoStr = plano ? ` do plano ${plano.trim()}` : "";
  let urgencia: string;
  if (dias == null) {
    urgencia = `Estamos revisando seu contrato${planoStr} e queremos cuidar da sua renovação.`;
  } else if (dias < 0) {
    urgencia = `Seu contrato${planoStr} venceu há ${Math.abs(dias)} dias.`;
  } else if (dias <= 30) {
    urgencia = `Seu contrato${planoStr} vence em ${dias} dias.`;
  } else {
    urgencia = `Seu contrato${planoStr} vence em ${dias} dias e queremos garantir as melhores condições pra você.`;
  }
  return `Olá ${first}, aqui é a Cecilia da K2 Network. ${urgencia} Posso te apresentar as condições especiais de renovação? 💙`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

  try {
    // Auth — aceita JWT de admin/supervisor OU header x-cron-secret (modo automático)
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const headerCron = req.headers.get("x-cron-secret") || "";
    let isCron = false;
    if (headerCron) {
      try {
        const { data: vaultSecret } = await admin.rpc("get_renov_cron_secret");
        if (vaultSecret && String(vaultSecret) === headerCron) isCron = true;
      } catch (e) {
        console.warn("[bulk-pilot] cron secret check fail:", e);
      }
    }

    let actorId: string | null = null;

    if (!isCron) {
      const authHeader = req.headers.get("Authorization") ?? "";
      const userClient = createClient(SUPABASE_URL, ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: { user } } = await userClient.auth.getUser();
      if (!user) {
        return new Response(JSON.stringify({ error: "unauthenticated" }), {
          status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", user.id);
      const allowed = (roles ?? []).some((r: any) => ["admin", "supervisor"].includes(String(r.role)));
      if (!allowed) {
        return new Response(JSON.stringify({ error: "forbidden" }), {
          status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      actorId = user.id;
    }

    const body = await req.json().catch(() => ({}));
    const planoRaw = body?.plano_nome ?? "200 MEGAS";
    const planos: string[] = Array.isArray(planoRaw)
      ? planoRaw.map((p: any) => String(p).trim()).filter(Boolean)
      : [String(planoRaw).trim()];
    const plano = planos.join(","); // apenas para log
    const limit = Math.max(1, Math.min(200, Number(body?.limit ?? 50)));
    const dryRun = body?.dry_run === true;
    const throttleMs = Math.max(500, Number(body?.throttle_ms ?? 3000));

    if (!dryRun) {
      const _botGuard = botDispatchGuard(body, corsHeaders);
      if (_botGuard) return _botGuard;
    }
    // AI pilot: conversas vão para a fila renov_ia (invisível para agentes humanos).
    // Padrão true — todo disparo de renovação agora é exclusivo da Cecília IA.
    const aiPilot = body?.ai_pilot !== false;
    const queueKey = aiPilot ? "renov_ia" : "renovacao";
    // Reciclagem: além de 'pendente' (mailing virgem), inclui contratos já
    // tocados que ficaram órfãos entre os crons especializados.
    // Cooldown em dias desde ultimo_contato_at para não repetir logo em seguida.
    const includeRecycled = body?.include_recycled !== false; // default true
    const cooldownEmNegociacaoDays = Math.max(1, Number(body?.cooldown_em_negociacao_days ?? 14));
    const cooldownAguardandoDays = Math.max(1, Number(body?.cooldown_aguardando_days ?? 21));

    const creds = getCloudCredentials();
    if (!creds && !dryRun) {
      return new Response(JSON.stringify({ error: "whatsapp_credentials_missing" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 1) Candidatos elegíveis
    // Exclui quem já recebeu disparo desde 00:00 UTC de hoje (Cecilia/renovação).
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const { data: jaEnviados } = await admin
      .from("renovacao_outreach")
      .select("renovacao_id")
      .gte("sent_at", startOfDay.toISOString())
      .eq("persona", "Cecilia");
    const excluidos = new Set((jaEnviados ?? []).map((r: any) => r.renovacao_id));

    // Pool maior porque a maioria não tem telefone cadastrado e precisa enriquecimento via IXC.
    // Sobreamostra ~10x e enriquece on-the-fly até atingir `limit` envios bem-sucedidos.
    const poolSize = Math.min(2000, limit * 30);
    // Elegibilidade: plano + pendente + CONTRATO VENCIDO + ATIVO + NÃO BLOQUEADO.
    // Bloqueado (status_internet != 'A') ou contrato não-ativo NÃO interessa.
    // Vencido: data_expiracao já passou (dias_para_vencer <= 0).
    const hojeISO = new Date().toISOString().slice(0, 10);
    const statusList = includeRecycled
      ? ["pendente", "em_negociacao", "aguardando_novo_contato"]
      : ["pendente"];
    const { data: pool, error: poolErr } = await admin
      .from("contratos_renovacao")
      .select("id, ixc_cliente_id, ixc_contrato_id, id_filial, cliente_nome, cliente_telefone, plano_nome, dias_para_vencer, status_negociacao, status_contrato, status_internet, data_expiracao, ultimo_contato_at")
      .in("plano_nome", planos)
      .in("status_negociacao", statusList)
      .eq("status_contrato", "A")
      .eq("status_internet", "A")
      .not("data_expiracao", "is", null)
      .lte("data_expiracao", hojeISO)
      .order("ultimo_contato_at", { ascending: true, nullsFirst: true })
      .limit(poolSize);
    if (poolErr) throw poolErr;


    // Mantém ordem por ultimo_contato_at: quem nunca foi contatado vem primeiro,
    // quem foi contatado recentemente (ex.: segunda chamada encerrada sem
    // interação) vai para o FINAL da fila de mailing.
    // Cooldown por status_negociacao: reciclagem só entra se ultimo_contato_at
    // for mais antigo que o cooldown configurado.
    const nowMs = Date.now();
    const cooldownMsByStatus: Record<string, number> = {
      pendente: 0,
      em_negociacao: cooldownEmNegociacaoDays * 86400_000,
      aguardando_novo_contato: cooldownAguardandoDays * 86400_000,
    };
    const passesCooldown = (r: any): boolean => {
      const st = String(r.status_negociacao ?? "").toLowerCase();
      const cd = cooldownMsByStatus[st] ?? 0;
      if (cd === 0) return true;
      if (!r.ultimo_contato_at) return true;
      return (nowMs - new Date(r.ultimo_contato_at).getTime()) >= cd;
    };

    // Cooldown pós-2ª chamada: cliente que passou por 1ª+2ª chamada Renov_IA e
    // não renovou só volta ao fluxo inicial (nova 1ª chamada) após 60 dias.
    // Regra de negócio memorizada em mem://features/renovacao-ia-cooldown-60d.
    const cooldownPos2aDays = Math.max(1, Number(body?.cooldown_pos_segunda_chamada_days ?? 60));
    const cutoff2a = new Date(Date.now() - cooldownPos2aDays * 86400_000).toISOString();
    const { data: recentesSegunda } = await admin
      .from("renovacao_outreach")
      .select("renovacao_id, ixc_contrato_id, phone, sent_at")
      .or("template_name.eq.renovacao_segunda_chamada_v1,metadata->>kind.eq.segunda_chamada")
      .gte("sent_at", cutoff2a)
      .limit(50000);
    const blocked2aByRenovId = new Set<string>();
    const blocked2aByContratoId = new Set<string>();
    for (const r of recentesSegunda ?? []) {
      if ((r as any).renovacao_id) blocked2aByRenovId.add(String((r as any).renovacao_id));
      if ((r as any).ixc_contrato_id) blocked2aByContratoId.add(String((r as any).ixc_contrato_id));
    }

    const candidatosPre = (pool ?? [])
      .filter((r: any) => !excluidos.has(r.id))
      .filter(passesCooldown);
    const candidatos = candidatosPre.filter((r: any) => {
      if (blocked2aByRenovId.has(String(r.id))) return false;
      if (r.ixc_contrato_id && blocked2aByContratoId.has(String(r.ixc_contrato_id))) return false;
      return true;
    });
    const bloqueadosCooldown60d = candidatosPre.length - candidatos.length;
    console.log("[renovacao-bulk-pilot] cooldown_pos_2a_bloqueados:", bloqueadosCooldown60d);
    // Para dry-run, mostra os primeiros candidatos (enriquece os 5 primeiros para o preview)
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || "";

    if (dryRun) {
      // Enriquece os 5 primeiros pra mostrar telefones reais no preview
      const previewRows = candidatos.slice(0, 5);
      for (const r of previewRows) {
        if (!r.cliente_telefone) {
          r.cliente_telefone = await enrichPhoneFromIxc(admin, IXC_TOKEN, r);
        }
      }
      const breakdown = {
        virgem: candidatos.filter((r: any) => String(r.status_negociacao) === "pendente").length,
        em_negociacao: candidatos.filter((r: any) => String(r.status_negociacao) === "em_negociacao").length,
        aguardando_novo_contato: candidatos.filter((r: any) => String(r.status_negociacao) === "aguardando_novo_contato").length,
      };
      return new Response(JSON.stringify({
        ok: true, dry_run: true, plano,
        pool_size: pool?.length ?? 0,
        ja_enviados_hoje: excluidos.size,
        candidatos: candidatos.length,
        escolhidos: Math.min(limit, candidatos.length),
        breakdown,
        include_recycled: includeRecycled,
        cooldowns: { em_negociacao_days: cooldownEmNegociacaoDays, aguardando_days: cooldownAguardandoDays },
        preview: previewRows.map((r: any) => ({
          renovacao_id: r.id,
          cliente_nome: r.cliente_nome,
          telefone: r.cliente_telefone,
          status_negociacao: r.status_negociacao,
          ultimo_contato_at: r.ultimo_contato_at,
          dias_para_vencer: r.dias_para_vencer,
        })),
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (candidatos.length === 0) {
      return new Response(JSON.stringify({
        ok: true, plano, attempted: 0,
        message: "Sem candidatos elegíveis (pendentes, não disparados hoje)",
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // 2) Detecção de "volta completa da fila": se os escolhidos para este lote
    //    já receberam outreach Cecilia anteriormente (ultimo_contato_at != null),
    //    significa que o mailing virgem acabou e estamos reciclando contatos.
    const escolhidosPreview = candidatos.slice(0, limit);
    const reciclados = escolhidosPreview.filter((r: any) => r.ultimo_contato_at).length;
    const reciclagemPct = escolhidosPreview.length
      ? Math.round((reciclados / escolhidosPreview.length) * 100)
      : 0;
    if (reciclagemPct >= 80) {
      await notifyAdminsPush({
        title: "🔁 Renov_IA: fila de mailing deu a volta",
        body: `Lote piloto "${plano}" está reciclando contatos (${reciclados}/${escolhidosPreview.length} já abordados). Considere pausar para evitar looping.`,
        level: "alto",
        url: "/crm?tab=renovacao",
        dedupeKey: `renov-mailing-loop-${plano}`,
      }).catch(() => {});
    }

    // 3) Processa em background. Retorna imediatamente.
    const runId = crypto.randomUUID();
    const maxTentativas = Math.min(candidatos.length, limit * 6);
    console.log(`[renovacao-bulk-pilot] run=${runId} plano="${plano}" alvo=${limit} pool=${candidatos.length} reciclagem=${reciclagemPct}% throttle=${throttleMs}ms by=${actorId ?? "cron"}`);

    const work = (async () => {
      let sent = 0, failed = 0, blocked = 0, noPhone = 0, tentativas = 0;
      for (const row of candidatos) {
        if (sent >= limit || tentativas >= maxTentativas) break;
        tentativas++;
        try {
          // Enriquece telefone se faltar
          let phoneRaw = row.cliente_telefone;
          if (!phoneRaw) {
            phoneRaw = await enrichPhoneFromIxc(admin, IXC_TOKEN, row);
          }
          if (!phoneRaw) { noPhone++; continue; }

          // Verificação LIVE no IXC: contrato ainda está ativo/não bloqueado?
          // Base local pode estar defasada (sync só puxa A/A e nunca "vê" quem
          // saiu desse estado). Sem esse check, disparamos para clientes
          // cancelados/bloqueados.
          const liveCheck = await verifyContractActiveLive(admin, IXC_TOKEN, row);
          if (!liveCheck.ok) {
            blocked++;
            await admin.from("renovacao_outreach").insert({
              renovacao_id: row.id,
              ixc_contrato_id: row.ixc_contrato_id,
              ixc_cliente_id: row.ixc_cliente_id,
              phone: phoneRaw,
              persona: "Cecilia",
              status: "failed",
              failure_category: "blocked",
              failure_reason: `ixc_live_check: ${liveCheck.reason ?? "not_active"}`,
              triggered_by: actorId,
              metadata: { pilot_run_id: runId, ixc_status: liveCheck.status, ixc_status_internet: liveCheck.statusInternet },
            });
            continue;
          }

          const guard = await checkOutbound(admin, {
            phone: phoneRaw,
            clientId: row.ixc_cliente_id,
            contractId: row.ixc_contrato_id,
            queueKey: "renovacao",
          });
          if (!guard.allowed) {
            blocked++;
            await admin.from("renovacao_outreach").insert({
              renovacao_id: row.id,
              ixc_contrato_id: row.ixc_contrato_id,
              ixc_cliente_id: row.ixc_cliente_id,
              phone: phoneRaw,
              persona: "Cecilia",
              status: "failed",
              failure_category: guard.reason === "optout" ? "optout" : "blocked",
              failure_reason: `${guard.reason}: ${guard.message ?? ""}`.slice(0, 500),
              triggered_by: actorId,
              metadata: { pilot_run_id: runId },
            });
            continue;
          }

          const phone = sanitizePhone(phoneRaw);
          const firstName = (row.cliente_nome || "").trim().split(/\s+/)[0] || "tudo bem";
          // Deriva velocidade atual/nova do plano do próprio contrato.
          // Se o plano_nome não é numérico reconhecível, pula (não arrisca mandar "de 200→300" errado).
          const megaAtualNum = Number(extractMegaAtual(row.plano_nome) ?? "0");
          if (!megaAtualNum) {
            failed++;
            await admin.from("renovacao_outreach").insert({
              renovacao_id: row.id, ixc_contrato_id: row.ixc_contrato_id, ixc_cliente_id: row.ixc_cliente_id,
              phone: phoneRaw, persona: "Cecilia", status: "failed",
              failure_category: "config", failure_reason: `plano_nome_invalido: ${row.plano_nome}`,
              triggered_by: actorId, metadata: { pilot_run_id: runId },
            });
            continue;
          }
          const velocidadeAtual = String(megaAtualNum);
          const velocidadeNova = String(megaAtualNum + 100);
          const result = await sendTemplate({
            creds: creds!,
            phone,
            templateName: "renovacao_presente_mega_v1",
            language: "pt_BR",
            variables: [firstName, velocidadeAtual, velocidadeNova],
          });

          await admin.from("renovacao_outreach").insert({
            renovacao_id: row.id,
            ixc_contrato_id: row.ixc_contrato_id,
            ixc_cliente_id: row.ixc_cliente_id,
            phone,
            persona: "Cecilia",
            template_name: "renovacao_presente_mega_v1",
            status: result.ok ? "sent" : "failed",
            failure_category: result.ok ? null : "meta_error",
            failure_reason: result.ok ? null : (result.error ?? "send_failed").slice(0, 500),
            meta_message_id: result.messageId ?? null,
            triggered_by: actorId,
            metadata: { pilot_run_id: runId, velocidade_atual: velocidadeAtual, velocidade_nova: velocidadeNova, ai_pilot: aiPilot, queue_key: queueKey, kind: String(row.status_negociacao) === "pendente" ? "virgem" : "reciclagem", origem_status: row.status_negociacao },
          });

          if (result.ok) {
            sent++;
            await logOutbound(admin, {
              phone, queueKey, functionName: "renovacao-bulk-pilot",
            });
            await admin.from("contratos_renovacao")
              .update({
                status_negociacao: "em_negociacao",
                ultimo_contato_at: new Date().toISOString(),
                responsavel_user_id: actorId,
              })
              .eq("id", row.id);

            try {
              const { data: existing } = await admin
                .from("whatsapp_conversations")
                .select("id")
                .eq("phone", phone)
                .order("last_message_at", { ascending: false })
                .limit(1).maybeSingle();
              const nowIso = new Date().toISOString();
              let convId: string | null = existing?.id ?? null;
              if (convId) {
                await admin.from("whatsapp_conversations")
                  .update({ queue_key: queueKey, status: "open", last_message_at: nowIso, updated_at: nowIso })
                  .eq("id", convId);
              } else {
                const { data: ins } = await admin.from("whatsapp_conversations")
                  .insert({ phone, queue_key: queueKey, status: "open", last_message_at: nowIso })
                  .select("id").maybeSingle();
                convId = ins?.id ?? null;
              }

              // Renderiza o corpo aprovado do template para exibição no histórico.
              const templateBody =
                `🎁 *Presente exclusivo para você*\n\n` +
                `Olá ${firstName}! 🎉\n\n` +
                `Temos uma novidade especial pra você!\n\n` +
                `Agradecemos por fazer parte da nossa história e confiar na K2 durante todo esse tempo. 💙\n\n` +
                `Como reconhecimento pela sua parceria, você acaba de ganhar um presente exclusivo: *+100 Mega* na sua conexão, sem nenhum custo adicional! 🚀\n\n` +
                `De *${velocidadeAtual} Mega* ➡️ *${velocidadeNova} Mega* ✨\n\n` +
                `Mais velocidade pra você assistir, jogar, trabalhar e aproveitar tudo o que ama, com a qualidade K2 de sempre. ⚡\n\n` +
                `Esse presente é nosso jeito de dizer: obrigado por caminhar com a gente. 🧡\n\n` +
                `[ Quero meu presente ]  [ Falar com atendente ]  [ Agora não ]`;

              if (convId) {
                await admin.from("whatsapp_messages").insert({
                  conversation_id: convId,
                  role: "assistant",
                  content: templateBody,
                  status: "sent",
                  wa_message_id: result.messageId ?? null,
                  metadata: {
                    source: "renovacao-bulk-pilot",
                    template: "renovacao_presente_mega_v1",
                    variables: { nome: firstName, velocidade_atual: velocidadeAtual, velocidade_nova: velocidadeNova },
                    pilot_run_id: runId,
                  },
                });
              }
            } catch (e) {
              console.warn("[renovacao-bulk-pilot] convo/msg upsert fail:", e);
            }
            await sleep(throttleMs);
          } else {
            failed++;
          }
        } catch (e) {
          failed++;
          console.error("[renovacao-bulk-pilot] row fail:", row.id, e);
        }
      }
      console.log(`[renovacao-bulk-pilot] run=${runId} DONE sent=${sent} failed=${failed} blocked=${blocked} sem_telefone=${noPhone} tentativas=${tentativas}`);
    })();

    // @ts-ignore EdgeRuntime existe no Deno deploy do Supabase
    if (typeof EdgeRuntime !== "undefined" && EdgeRuntime?.waitUntil) {
      // @ts-ignore
      EdgeRuntime.waitUntil(work);
    } else {
      work.catch((e) => console.error("[renovacao-bulk-pilot] bg fail:", e));
    }

    const etaSec = Math.ceil((limit * (throttleMs + 1500)) / 1000); // throttle + ~1.5s por IXC/Meta
    return new Response(JSON.stringify({
      ok: true, plano, run_id: runId,
      attempted: limit,
      pool_size: pool?.length ?? 0,
      candidatos: candidatos.length,
      ja_enviados_hoje: excluidos.size,
      eta_seconds: etaSec,
      message: `Piloto iniciado em background — meta de ${limit} envios. Acompanhe os KPIs.`,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("[renovacao-bulk-pilot] error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
