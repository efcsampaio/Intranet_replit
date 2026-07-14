// Webhook receptor para Evolution API.
// Configure na Evolution: Webhook URL = https://gbmcwnaidgnnihriqebk.supabase.co/functions/v1/whatsapp-webhook
// Eventos: MESSAGES_UPSERT
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { resolveEvolutionInstance } from "../_shared/evolution.ts";
import { getCloudCredentials, sendHandoffByContact } from "../_shared/whatsapp-cloud.ts";
import { fetchPixDetailsFromEmv, fetchPixForContract, fetchPixForTitle, type PixResult } from "../_shared/ixc-pix.ts";
import { adminLogin } from "../_shared/ixc-session.ts";
import { notifyAdminsPush } from "../_shared/notify-admins-push.ts";
import { isOptOutMessage, registerOptOut } from "../_shared/outbound-guard.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

// Atualiza conversa de renovação preservando queue_key='renov_ia' (piloto IA, invisível para agentes).
// Quando a conversa for renov_ia, NÃO setamos human_handoff=true para não vazar pra fila dos operadores.
async function updateRenovConvSafe(admin: any, conversationId: string, opts: { wantHandoff?: boolean }) {
  const { data: cv } = await admin.from("whatsapp_conversations").select("queue_key").eq("id", conversationId).maybeSingle();
  const isAiPilot = cv?.queue_key === "renov_ia";
  const patch: Record<string, unknown> = { status: "open" };
  if (!isAiPilot) patch.queue_key = "renovacao";
  patch.human_handoff = isAiPilot ? false : !!opts.wantHandoff;
  await admin.from("whatsapp_conversations").update(patch).eq("id", conversationId);
  return { isAiPilot };
}



function extractText(msg: any): string {
  if (!msg) return "";
  return (
    msg.conversation ??
    msg.extendedTextMessage?.text ??
    msg.imageMessage?.caption ??
    msg.videoMessage?.caption ??
    msg.documentMessage?.caption ??
    ""
  );
}

function extractAudio(msg: any): { base64?: string; mimetype?: string; hasAudio: boolean } {
  if (!msg) return { hasAudio: false };
  const audio = msg.audioMessage ?? msg.pttMessage;
  if (!audio) return { hasAudio: false };
  // Evolution às vezes anexa o base64 em msg.base64 (configurável no webhook)
  return {
    base64: msg.base64 ?? audio.base64,
    mimetype: audio.mimetype ?? "audio/ogg",
    hasAudio: true,
  };
}

async function fetchAudioBase64FromEvolution(
  evoUrl: string,
  evoKey: string,
  instance: string,
  messageKey: any,
): Promise<string | null> {
  try {
    const base = (/^https?:\/\//i.test(evoUrl) ? evoUrl : `https://${evoUrl}`).replace(/\/$/, "");
    const r = await fetch(`${base}/chat/getBase64FromMediaMessage/${instance}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: evoKey },
      body: JSON.stringify({ message: { key: messageKey }, convertToMp4: false }),
    });
    if (!r.ok) {
      console.error("getBase64FromMediaMessage fail:", r.status, (await r.text()).slice(0, 200));
      return null;
    }
    const j = await r.json();
    return j.base64 ?? j.body?.base64 ?? null;
  } catch (e) {
    console.error("getBase64FromMediaMessage exception:", e);
    return null;
  }
}

async function transcribeAudio(
  apiKey: string,
  base64: string,
  mimetype: string,
): Promise<string | null> {
  try {
    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: "google/gemini-2.5-flash",
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: "Transcreva fielmente este áudio em português. Retorne APENAS o texto transcrito, sem comentários." },
              { type: "input_audio", input_audio: { data: base64, format: mimetype.includes("mp3") ? "mp3" : "ogg" } },
            ],
          },
        ],
      }),
    });
    if (!res.ok) {
      console.error("transcribe fail:", res.status, (await res.text()).slice(0, 300));
      return null;
    }
    const j = await res.json();
    return j.choices?.[0]?.message?.content?.trim() ?? null;
  } catch (e) {
    console.error("transcribe exception:", e);
    return null;
  }
}

// Baixa um áudio inbound do WhatsApp Cloud (Meta) e devolve {base64, mimetype}.
// Usa o token Cloud já configurado para a Graph API.
async function fetchCloudAudioBase64(
  mediaId: string,
): Promise<{ base64: string; mimetype: string } | null> {
  try {
    const creds = getCloudCredentials();
    if (!creds) return null;
    const metaResp = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(mediaId)}`, {
      headers: { Authorization: `Bearer ${creds.token}` },
    });
    if (!metaResp.ok) {
      console.error("cloud audio meta lookup fail:", metaResp.status, (await metaResp.text()).slice(0, 200));
      return null;
    }
    const meta = await metaResp.json();
    if (!meta?.url) return null;
    const fileResp = await fetch(meta.url, {
      headers: { Authorization: `Bearer ${creds.token}` },
    });
    if (!fileResp.ok) {
      console.error("cloud audio download fail:", fileResp.status);
      return null;
    }
    const buf = new Uint8Array(await fileResp.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
    return { base64: btoa(bin), mimetype: meta.mime_type || "audio/ogg" };
  } catch (e) {
    console.error("fetchCloudAudioBase64 exception:", e);
    return null;
  }
}



function normalizePhone(jid: string): string {
  // 5511999999999@s.whatsapp.net -> 5511999999999
  return (jid || "").replace(/@.*$/, "").replace(/\D/g, "");
}

function extractMetaCloudIncoming(payload: any): null | { ignored?: string; phone?: string; text?: string; key?: any; pushName?: string; metadata?: Record<string, unknown>; phoneNumberId?: string; buttonPayload?: string } {
  if (payload?.object !== "whatsapp_business_account" && !Array.isArray(payload?.entry)) return null;
  const changes = (payload.entry || []).flatMap((entry: any) => entry?.changes || []);
  const value = changes.find((change: any) => change?.field === "messages" || change?.value?.messaging_product === "whatsapp")?.value;
  const msg = value?.messages?.[0];
  const statuses = Array.isArray(value?.statuses) ? value.statuses : [];
  const phoneNumberId = value?.metadata?.phone_number_id ? String(value.metadata.phone_number_id) : undefined;
  if (!msg && statuses.length > 0) {
    return { ignored: "meta_status_batch", statuses, phoneNumberId } as any;
  }
  if (!msg) return { ignored: "meta_status_or_empty", phoneNumberId };

  const phone = normalizePhone(msg.from || "");
  const pushName = value?.contacts?.[0]?.profile?.name;
  const buttonPayload =
    msg.button?.payload ??
    msg.interactive?.button_reply?.id ??
    msg.interactive?.list_reply?.id ??
    undefined;
  const text =
    msg.text?.body ??
    msg.button?.text ??
    msg.interactive?.button_reply?.title ??
    msg.interactive?.list_reply?.title ??
    msg.image?.caption ??
    msg.video?.caption ??
    msg.document?.caption ??
    "";

  return {
    phone,
    text,
    pushName,
    phoneNumberId,
    buttonPayload,
    key: { id: msg.id, remoteJid: `${phone}@s.whatsapp.net`, fromMe: false },
    metadata: { provider: "whatsapp_cloud", message_id: msg.id, message_type: msg.type, phone_number_id: phoneNumberId, raw: msg },
  };
}

async function findRecentAtlasPilotLead(admin: any, phone: string): Promise<any | null> {
  const phoneDigits = normalizePhone(phone);
  if (!phoneDigits) return null;
  const variants = Array.from(new Set([
    phoneDigits,
    phoneDigits.replace(/^55/, ""),
    phoneDigits.startsWith("55") ? phoneDigits : `55${phoneDigits}`,
  ].filter(Boolean)));
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const { data: leadRows, error } = await admin
    .from("atlas_campaign_leads")
    .select("id, campaign_id, phone, whatsapp, current_stage, status, last_interaction_at, created_at, lead_ref")
    .or(variants.map((p) => `phone.eq.${p}`).concat(variants.map((p) => `whatsapp.eq.${p}`)).join(","))
    .in("status", ["active", "pending"])
    .gte("last_interaction_at", since)
    .order("last_interaction_at", { ascending: false, nullsFirst: false })
    .limit(1);
  if (error) {
    console.warn("[atlas-pilot] lead lookup failed:", error.message);
    return null;
  }
  const lead = leadRows?.[0] ?? null;
  if (!lead?.id) return null;

  const { data: sent } = await admin
    .from("atlas_campaign_events")
    .select("id, created_at")
    .eq("campaign_lead_id", lead.id)
    .eq("event_type", "pilot_sent")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return sent?.id ? lead : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  // Meta Cloud API webhook verification (GET hub.challenge)
  if (req.method === "GET") {
    const url = new URL(req.url);
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token");
    const challenge = url.searchParams.get("hub.challenge");
    const expected = Deno.env.get("WHATSAPP_VERIFY_TOKEN");
    console.log("webhook GET verify:", {
      mode,
      tokenLen: token?.length, expectedLen: expected?.length,
      tokenPrefix: token?.slice(0, 4), expectedPrefix: expected?.slice(0, 4),
      tokenSuffix: token?.slice(-4), expectedSuffix: expected?.slice(-4),
      match: token === expected,
    });
    if (mode === "subscribe" && expected && token === expected && challenge) {
      return new Response(challenge, {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "text/plain" },
      });
    }
    return new Response("forbidden", { status: 403, headers: corsHeaders });
  }

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const payload = await req.json().catch(() => ({}));
    console.log("webhook received:", JSON.stringify(payload).slice(0, 500));

    let data = payload.data || payload;
    let key: any = {};
    let phone = "";
    let text = "";
    let pushName: string | undefined;
    let messageMetadata: Record<string, unknown> = {};
    let audioTranscribed = false;

    const metaCloudIncoming = extractMetaCloudIncoming(payload);

    // ── Roteamento por phone_number_id (2º número WABA: Lembrete D-1 / Sofia)
    // Todas as mensagens que chegam pelo número dedicado do lembrete de vencimento
    // são tratadas pela função lembrete-vencimento-ai-respond e não passam pelo
    // fluxo padrão do webhook.
    const LEMBRETE_PHONE_ID = Deno.env.get("WHATSAPP_LEMBRETE_PHONE_ID") || "";
    if (LEMBRETE_PHONE_ID && metaCloudIncoming?.phoneNumberId === LEMBRETE_PHONE_ID && !metaCloudIncoming?.ignored) {
      const atlasPilotLead = await findRecentAtlasPilotLead(admin, metaCloudIncoming.phone || "");
      if (atlasPilotLead?.id) {
        console.log("[atlas-pilot] inbound on lembrete number; bypassing lembrete bot", {
          phone: metaCloudIncoming.phone,
          campaign_lead_id: atlasPilotLead.id,
          campaign_id: atlasPilotLead.campaign_id,
        });
      } else {
      try {
        const supaUrl = Deno.env.get("SUPABASE_URL")!;
        const svcKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
        await fetch(`${supaUrl}/functions/v1/lembrete-vencimento-ai-respond`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${svcKey}` },
          body: JSON.stringify({
            phone: metaCloudIncoming.phone,
            text: metaCloudIncoming.text,
            button_payload: metaCloudIncoming.buttonPayload || metaCloudIncoming.text,
          }),
        }).catch((e) => console.warn("[lembrete-d1 route] invoke fail:", String(e)));
      } catch (e) {
        console.error("[lembrete-d1 route] error:", e);
      }
      return new Response(JSON.stringify({ ok: true, routed: "lembrete_d1" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    if (metaCloudIncoming?.ignored === "meta_status_batch") {
      const statuses = (metaCloudIncoming as any).statuses as any[];
      for (const st of statuses) {
        const waId = st?.id;
        const stName = st?.status as string | undefined;
        if (!waId || !stName) continue;
        const tsIso = st?.timestamp ? new Date(Number(st.timestamp) * 1000).toISOString() : new Date().toISOString();
        const patch: Record<string, any> = { status: stName };
        if (stName === "delivered") patch.delivered_at = tsIso;
        if (stName === "read") patch.read_at = tsIso;
        let errorDetail: string | null = null;
        if (stName === "failed") {
          patch.failed_at = tsIso;
          const errs = (st?.errors || []) as any[];
          patch.error_detail = JSON.stringify(errs).slice(0, 500);
          if (errs.length) {
            const e = errs[0] || {};
            const parts = [
              e.code != null ? `[${e.code}]` : null,
              e.title || e.message || null,
              e?.error_data?.details || null,
            ].filter(Boolean);
            errorDetail = parts.join(" ").slice(0, 500);
          }
          console.warn("[webhook] meta status failed", {
            waId,
            recipient: st?.recipient_id,
            errors: errs,
          });
        }
        const { error: upErr } = await admin
          .from("whatsapp_messages")
          .update(patch)
          .eq("wa_message_id", waId);
        if (upErr) console.warn("status update failed", waId, upErr.message);
        // K2Cob: também propaga status (e motivo da falha) para k2cob_messages e outreach
        const k2patch: Record<string, any> = { wa_status: stName };
        if (errorDetail) k2patch.error_detail = errorDetail;
        await admin.from("k2cob_messages").update(k2patch).eq("wa_message_id", waId);
        const outreachPatch: Record<string, any> = {};
        if (stName === "delivered") outreachPatch.delivered_at = tsIso;
        if (stName === "read") outreachPatch.read_at = tsIso;
        if (Object.keys(outreachPatch).length) {
          await admin.from("k2cob_outreach").update(outreachPatch).eq("wa_message_id", waId);
        }
        // Lembrete D-1: propaga wa_status (sent/delivered/read/failed) para
        // lembrete_vencimento_outreach para que o dashboard mostre os ticks corretos.
        {
          const lembretePatch: Record<string, any> = { wa_status: stName };
          if (errorDetail) lembretePatch.wa_error = errorDetail;
          await admin
            .from("lembrete_vencimento_outreach")
            .update(lembretePatch)
            .eq("wa_message_id", waId);
        }
        // Renovação: propaga status real da Meta para renovacao_outreach (via meta_message_id)
        try {
          const { data: renRow } = await admin
            .from("renovacao_outreach")
            .select("id, status")
            .eq("meta_message_id", waId)
            .maybeSingle();
          if (renRow) {
            const cur = String(renRow.status ?? "");
            // ordem: failed/replied são terminais; não rebaixar read→delivered→sent
            const rank: Record<string, number> = { sent: 1, delivered: 2, read: 3, replied: 4, failed: 5 };
            const renPatch: Record<string, any> = {};
            if (stName === "failed") {
              renPatch.status = "failed";
              renPatch.failure_category = "meta_delivery_failed";
              renPatch.failure_reason = errorDetail ?? "Meta delivery failed";
            } else if (stName === "delivered" || stName === "read") {
              if ((rank[stName] ?? 0) > (rank[cur] ?? 0)) renPatch.status = stName;
            }
            if (Object.keys(renPatch).length) {
              await admin.from("renovacao_outreach").update(renPatch).eq("id", renRow.id);
            }
          }
        } catch (e) {
          console.warn("[webhook] renovacao_outreach status propagate failed", waId, e);
        }
      }
      return new Response(JSON.stringify({ ok: true, statuses: statuses.length }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (metaCloudIncoming?.ignored) {
      return new Response(JSON.stringify({ ignored: metaCloudIncoming.ignored }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (metaCloudIncoming) {
      key = metaCloudIncoming.key || {};
      phone = metaCloudIncoming.phone || "";
      text = metaCloudIncoming.text || "";
      pushName = metaCloudIncoming.pushName;
      messageMetadata = metaCloudIncoming.metadata || {};
      console.log("cloud inbound parsed:", {
        phone,
        textLen: text.length,
        messageId: (messageMetadata as any).message_id,
        messageType: (messageMetadata as any).message_type,
      });
    } else {
      // Evolution v2 envelope
      const event = payload.event || payload.type;
      data = payload.data || payload;

      if (event !== "messages.upsert" && event !== "MESSAGES_UPSERT") {
        return new Response(JSON.stringify({ ignored: event }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      key = data.key || {};
      const fromMe = key.fromMe === true;
      const remoteJid: string = key.remoteJid || "";
      phone = normalizePhone(remoteJid);
      text = extractText(data.message);
      pushName = data.pushName;
      messageMetadata = { provider: "evolution", evolution_key: key, push_name: pushName };
      console.log("evolution inbound parsed:", { phone, textLen: text.length, fromMe, remoteJid });

      // Ignora grupos, status e mensagens enviadas pelo próprio bot
      if (!phone || remoteJid.includes("@g.us") || remoteJid.includes("status@") || fromMe) {
        return new Response(JSON.stringify({ ignored: "filtered" }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    if (!phone) {
      return new Response(JSON.stringify({ ignored: "filtered" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Idempotência: Meta reentrega o mesmo webhook quando demora > 20s.
    // Se já persistimos esta mensagem (mesmo wa_message_id), ignora para evitar
    // duplicar inbound e disparar a IA duas vezes.
    const incomingMsgId = (messageMetadata as any)?.message_id ?? key?.id ?? null;
    if (incomingMsgId) {
      const { data: dup } = await admin
        .from("whatsapp_messages")
        .select("id")
        .eq("wa_message_id", incomingMsgId)
        .limit(1)
        .maybeSingle();
      if (dup?.id) {
        console.log("[webhook] duplicate inbound ignored:", incomingMsgId);
        return new Response(JSON.stringify({ ignored: "duplicate", wa_message_id: incomingMsgId }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }




    // Detecta mídia inbound do Meta Cloud (image/document/video/audio/sticker/voice)
    // — quando não há caption, text fica vazio, mas precisamos continuar
    // processando para espelhar o anexo na fila do operador K2Cob.
    const cloudRaw = (messageMetadata as any)?.raw;
    const cloudMsgType = (messageMetadata as any)?.message_type as string | undefined;
    const hasCloudMedia = !!cloudRaw && !!(
      cloudRaw.image || cloudRaw.document || cloudRaw.video ||
      cloudRaw.audio || cloudRaw.voice || cloudRaw.sticker
    );

    // Se não tem texto, tenta tratar como áudio (Evolution) ou continua com
    // placeholder se for mídia Meta Cloud (capturada no mirror K2Cob mais abaixo).
    if (!text.trim()) {
      const audio = extractAudio(data.message);
      if (audio.hasAudio) {
        const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
        const EVO_URL = Deno.env.get("EVOLUTION_API_URL");
        const EVO_KEY = Deno.env.get("EVOLUTION_API_KEY");
        let EVO_INSTANCE: string | undefined =
          (typeof payload.instance === "string" && payload.instance) ||
          (typeof data.instance === "string" && data.instance) ||
          Deno.env.get("EVOLUTION_INSTANCE") || undefined;

        if (EVO_URL && EVO_KEY) {
          try {
            const r = await resolveEvolutionInstance({
              url: EVO_URL, apiKey: EVO_KEY, hint: EVO_INSTANCE,
            });
            EVO_INSTANCE = r.instance;
          } catch (e) {
            console.warn("resolveEvolutionInstance fail:", e);
          }
        }

        let b64 = audio.base64;
        if (!b64 && EVO_URL && EVO_KEY && EVO_INSTANCE) {
          b64 = await fetchAudioBase64FromEvolution(EVO_URL, EVO_KEY, EVO_INSTANCE, key) ?? undefined;
        }
        if (b64 && LOVABLE_API_KEY) {
          const transcript = await transcribeAudio(LOVABLE_API_KEY, b64, audio.mimetype ?? "audio/ogg");
          if (transcript) {
            text = transcript;
            audioTranscribed = true;
            console.log("audio transcrito (len):", transcript.length);
          }
        }
        if (!text.trim()) {
          console.warn("audio recebido mas não foi possível transcrever");
          return new Response(JSON.stringify({ ignored: "audio_untranscribed" }), {
            status: 200,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      } else if (hasCloudMedia) {
        // Áudio Meta Cloud: baixa via Graph API e transcreve com Gemini multimodal
        // para que a Cecília (e demais bots) possam responder normalmente.
        const cloudAudioId: string | undefined =
          cloudRaw.audio?.id || cloudRaw.voice?.id;
        if (cloudAudioId) {
          const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
          const dl = await fetchCloudAudioBase64(cloudAudioId);
          if (dl && LOVABLE_API_KEY) {
            const transcript = await transcribeAudio(LOVABLE_API_KEY, dl.base64, dl.mimetype);
            if (transcript) {
              text = transcript;
              audioTranscribed = true;
              console.log("cloud audio transcrito (len):", transcript.length);
            }
          }
        }
        if (!text.trim()) {
          const kindLabel =
            cloudRaw.image ? "imagem" :
            cloudRaw.sticker ? "figurinha" :
            cloudRaw.audio || cloudRaw.voice ? "áudio" :
            cloudRaw.video ? "vídeo" :
            cloudRaw.document ? "documento" : (cloudMsgType ?? "anexo");
          text = `[${kindLabel}]`;
          console.log("cloud media inbound sem transcrição:", kindLabel);
        }

      } else {
        return new Response(JSON.stringify({ ignored: "empty" }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // === Comando do supervisor: "upgrade <fone> [novo plano]" ===
    // Permite ao supervisor confirmar a aplicação do upgrade pra que a Cecília
    // envie a mensagem final ao cliente. Só responde ao número configurado.
    try {
      const SUPERVISOR = Deno.env.get("RENOVACAO_AI_SUPERVISOR_PHONE") || "5511981969605";
      if (phone === SUPERVISOR) {
        const m = String(text).trim().match(/^upgrade\s+(\d{10,13})(?:\s+(.+))?$/i);
        if (m) {
          const target = m[1].replace(/\D/g, "");
          const planoOverride = (m[2] || "").trim() || null;
          const SB_URL = Deno.env.get("SUPABASE_URL")!;
          const SB_SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
          try {
            const r = await fetch(`${SB_URL}/functions/v1/renovacao-ai-respond`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${SB_SR}` },
              body: JSON.stringify({ supervisor_confirm: true, target_phone: target, plano_nome: planoOverride }),
            });
            const j = await r.json().catch(() => ({}));
            console.log("[webhook] supervisor upgrade trigger →", j);
          } catch (e) {
            console.warn("[webhook] supervisor upgrade trigger falhou:", e);
          }
          return new Response(
            JSON.stringify({ ok: true, supervisor_upgrade_for: target }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
      }
    } catch (e) {
      console.warn("[webhook] supervisor command handling failed:", e);
    }



    // Atlas tem prioridade sobre outros bots quando houve template piloto recente
    // no mesmo número da WABA. Sem isso, respostas ao piloto caem no bot de
    // lembrete/cobrança porque o phone_number_id é compartilhado.
    const atlasPilotLead = await findRecentAtlasPilotLead(admin, phone);

    // Encontra ou cria conversa
    let existing: any | null = null;
    if (atlasPilotLead?.id) {
      const { data: atlasExisting } = await admin
        .from("whatsapp_conversations")
        .select("id, status, human_handoff, lead_id")
        .eq("phone", phone)
        .eq("queue_key", "atlas_pilot")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      existing = atlasExisting ?? null;
    }
    if (!existing && !atlasPilotLead?.id) {
      const { data: regularExisting } = await admin
        .from("whatsapp_conversations")
        .select("id, status, human_handoff, lead_id")
        .eq("phone", phone)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      existing = regularExisting ?? null;
    }

    // Se a última conversa do telefone já foi encerrada, NÃO reabre — cria nova.
    // Caso contrário, qualquer resposta posterior do cliente faria a conversa
    // encerrada voltar para a fila como "aguardando".
    const CLOSED_STATUSES = new Set([
      "closed", "encerrada", "encerrado", "finalizado", "finalizada",
    ]);
    const existingIsClosed = !!existing && CLOSED_STATUSES.has(String(existing.status || "").toLowerCase());

    let conversationId: string | undefined = existingIsClosed ? undefined : existing?.id;
    let humanHandoff = existingIsClosed ? false : (existing?.human_handoff ?? false);

    if (atlasPilotLead?.id && (!conversationId || existing?.status === "closed")) {
      const { data: createdAtlas, error: atlasConvErr } = await admin
        .from("whatsapp_conversations")
        .insert({
          phone,
          status: "open",
          queue_key: "atlas_pilot",
          human_handoff: false,
        })
        .select("id")
        .single();
      if (atlasConvErr) throw atlasConvErr;
      conversationId = createdAtlas.id;
      humanHandoff = false;
    } else if (!conversationId) {
      // Tenta vincular a um lead existente pelo whatsapp
      const { data: lead } = await admin
        .from("leads")
        .select("id")
        .eq("whatsapp", phone)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const { data: created, error: convErr } = await admin
        .from("whatsapp_conversations")
        .insert({
          phone,
          lead_id: lead?.id ?? existing?.lead_id ?? null,
          status: "open",
        })
        .select("id")
        .single();

      if (convErr) throw convErr;
      conversationId = created.id;
    } else {
      const convPatch: Record<string, unknown> = { last_message_at: new Date().toISOString(), status: "open" };
      if (atlasPilotLead?.id) {
        convPatch.queue_key = "atlas_pilot";
        convPatch.human_handoff = false;
        humanHandoff = false;
      }
      await admin
        .from("whatsapp_conversations")
        .update(convPatch)
        .eq("id", conversationId);
    }

    // === Regra: nova janela Meta iniciada por template de bot invalida human_handoff legado ===
    // Se nas últimas 30h um template automático (renovacao / k2cob / churn / retencao_final /
    // lembrete_*) foi disparado no telefone E nenhum operador humano enviou nada depois,
    // trata como "novo contato" — a IA da persona correta responde, mesmo que a conversa
    // tenha human_handoff=true herdado de atendimento antigo. Isso evita clientes caírem
    // direto na fila humana só porque foram atendidos manualmente semanas atrás.
    if (humanHandoff && conversationId && !atlasPilotLead?.id) {
      try {
        const since = new Date(Date.now() - 30 * 60 * 60 * 1000).toISOString();
        const isBotSource = (src: string) => {
          if (!src) return false;
          if (src.startsWith("renovacao")) return true;
          if (src.startsWith("k2cob")) return true;
          if (src.startsWith("churn")) return true;
          if (src.startsWith("retencao")) return true;
          if (src.startsWith("lembrete")) return true;
          if (src.startsWith("sorte")) return true;
          if (src.startsWith("winback")) return true;
          return false;
        };
        const { data: recentOutbounds } = await admin
          .from("whatsapp_messages")
          .select("id, role, metadata, created_at")
          .eq("conversation_id", conversationId)
          .eq("role", "assistant")
          .gte("created_at", since)
          .order("created_at", { ascending: false })
          .limit(10);
        const rows = (recentOutbounds ?? []) as Array<{ metadata: any; created_at: string }>;
        let botTemplateAt: string | null = null;
        let operatorAt: string | null = null;
        for (const r of rows) {
          const src = String(r?.metadata?.source ?? "");
          const isOperator = r?.metadata?.operator === true || src === "operator" || src === "whatsapp_operator_send";
          if (isOperator && !operatorAt) operatorAt = r.created_at;
          if (isBotSource(src) && r?.metadata?.template && !botTemplateAt) botTemplateAt = r.created_at;
        }
        const botOpenedNewWindow = !!botTemplateAt && (!operatorAt || operatorAt < botTemplateAt);
        if (botOpenedNewWindow) {
          console.log("[webhook] bot-template opened new Meta window → clearing legacy human_handoff", {
            conversationId, botTemplateAt, operatorAt,
          });
          await admin
            .from("whatsapp_conversations")
            .update({ human_handoff: false })
            .eq("id", conversationId);
          humanHandoff = false;
        }
      } catch (e) {
        console.warn("[webhook] fresh-window handoff-clear check failed:", (e as any)?.message);
      }
    }

    // Captura mídia inbound (Meta Cloud) ANTES de inserir a mensagem, para que
    // a operação humana (K2Talks/K2Cob) consiga abrir/ouvir o anexo direto do
    // bucket privado k2cob-attachments. O `messageMetadata` recebe media_url e
    // media_type, que o frontend lê para renderizar imagem/áudio/vídeo/doc.
    let inboundMediaUrl: string | null = null;
    let inboundMediaType: string | null = null;
    try {
      const raw = (messageMetadata as any)?.raw;
      const mediaNode =
        raw?.image || raw?.document || raw?.audio || raw?.video ||
        raw?.voice || raw?.sticker || null;
      const creds = getCloudCredentials();
      if (creds && raw && mediaNode?.id) {
        const kind =
          raw.image ? "image" :
          raw.sticker ? "image" :
          raw.audio || raw.voice ? "audio" :
          raw.video ? "video" :
          "document";
        const metaRes = await fetch(
          `https://graph.facebook.com/v21.0/${mediaNode.id}`,
          { headers: { Authorization: `Bearer ${creds.token}` } },
        );
        const metaJson = await metaRes.json().catch(() => ({} as any));
        const downloadUrl = metaJson?.url as string | undefined;
        const mime = (metaJson?.mime_type || mediaNode?.mime_type || "application/octet-stream") as string;
        if (downloadUrl) {
          const fileRes = await fetch(downloadUrl, {
            headers: { Authorization: `Bearer ${creds.token}` },
          });
          if (fileRes.ok) {
            const buf = new Uint8Array(await fileRes.arrayBuffer());
            const ext = (mime.split("/")[1] || "bin").split(";")[0].replace(/[^a-z0-9]/gi, "") || "bin";
            const path = `inbound/${conversationId}/${mediaNode.id}.${ext}`;
            const { error: upErr } = await admin.storage
              .from("k2cob-attachments")
              .upload(path, buf, { contentType: mime, upsert: true });
            if (!upErr) {
              const { data: signed } = await admin.storage
                .from("k2cob-attachments")
                .createSignedUrl(path, 60 * 60 * 24 * 365);
              if (signed?.signedUrl) {
                inboundMediaUrl = signed.signedUrl;
                inboundMediaType = kind;
              }
            } else {
              console.warn("[webhook] inbound media upload failed:", upErr.message);
            }
          } else {
            console.warn("[webhook] inbound media download failed", fileRes.status);
          }
        }
      }
    } catch (mErr) {
      console.warn("[webhook] inbound media capture error:", (mErr as any)?.message);
    }

    // Persiste mensagem do usuário
    const waMsgId = (messageMetadata as any)?.wa_message_id ?? (messageMetadata as any)?.message_id ?? key?.id ?? null;
    await admin.from("whatsapp_messages").insert({
      conversation_id: conversationId,
      role: "user",
      content: text,
      metadata: {
        ...messageMetadata,
        push_name: pushName,
        audio_transcribed: audioTranscribed,
        media_url: inboundMediaUrl,
        media_type: inboundMediaType,
      },
      wa_message_id: waMsgId,
    });

    if (atlasPilotLead?.id) {
      try {
        await admin
          .from("atlas_campaign_leads")
          .update({
            current_stage: "interagiu",
            last_interaction_at: new Date().toISOString(),
          })
          .eq("id", atlasPilotLead.id);
        await admin.from("atlas_campaign_events").insert({
          campaign_id: atlasPilotLead.campaign_id,
          campaign_lead_id: atlasPilotLead.id,
          event_type: "pilot_replied",
          payload: {
            phone,
            text: text.slice(0, 1000),
            conversation_id: conversationId,
            audio_transcribed: audioTranscribed,
            message_type: (messageMetadata as any)?.message_type ?? null,
          },
        });
        const ref: any = atlasPilotLead.lead_ref ?? {};
        const cpf = String(ref.cpf ?? "").replace(/\D+/g, "");
        if (cpf.length === 11) {
          await admin
            .from("atlas_opportunities")
            .update({
              last_contact_at: new Date().toISOString(),
              status: "EM_QUALIFICACAO_ELIS",
            })
            .eq("campaign_id", atlasPilotLead.campaign_id)
            .eq("cpf", cpf);
        }
      } catch (e) {
        console.warn("[atlas-pilot] failed to register reply:", (e as any)?.message);
      }

      // Encaminha o histórico da conversa para o(s) master(s) — solicitado
      // para acompanhamento em tempo real das interações do piloto Atlas.
      try {
        const { data: hist } = await admin
          .from("whatsapp_messages")
          .select("role, content, created_at, status")
          .eq("conversation_id", conversationId!)
          .order("created_at", { ascending: true })
          .limit(60);
        const fmt = (iso: string) =>
          new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo",
            day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
        const transcript = (hist ?? []).map((m: any) => {
          const who = (m.role === "user" || m.role === "client") ? "👤 Cliente"
            : m.role === "system" ? "⚙️ Sistema" : "🤖 Elis";
          const body = String(m.content ?? "").slice(0, 800);
          return `[${fmt(m.created_at)}] ${who}:\n${body}`;
        }).join("\n\n");
        const ref: any = atlasPilotLead.lead_ref ?? {};
        const nomeLead = ref.name ?? ref.nome ?? pushName ?? "";
        const header = `📡 *Atlas Piloto — nova resposta*\n` +
          `Cliente: ${nomeLead || "(sem nome)"}\n` +
          `Telefone: ${phone}\n` +
          `Última msg: ${String(text ?? "").slice(0, 300)}\n\n` +
          `— Histórico —`;
        await admin.functions.invoke("notify-master", {
          body: {
            kind: "client_response",
            message: `${header}\n\n${transcript}`,
            conversation_id: conversationId,
            phone,
            client_name: nomeLead || undefined,
            meta: { source: "atlas_pilot", campaign_id: atlasPilotLead.campaign_id },
          },
        });
      } catch (e) {
        console.warn("[atlas-pilot] failed to forward transcript to master:", (e as any)?.message);
      }
    }


    // Opt-out: cliente respondeu SAIR/PARAR/CANCELAR. Registra para bloquear todos
    // os envios outbound futuros (Meta spam compliance).
    if (isOptOutMessage(text)) {
      await registerOptOut(admin as any, {
        phone,
        reason: text.slice(0, 120),
        source: "whatsapp_webhook",
      });
      console.log("[webhook] opt-out registered for", phone);
    }



    // Nota: o espelhamento para a fila K2Cob (com upload do anexo no bucket
    // k2cob-attachments) ocorre mais abaixo no bloco "K2Cob: espelha inbound".
    // O mirror antigo aqui foi removido porque inseria linhas sem mídia, fazendo
    // os operadores receberem mensagens em branco quando o cliente mandava só anexo.


    // Atualiza imediatamente o card da campanha de winback (se houver) p/ refletir
    // que o cliente está interagindo — sem esperar handoff/sweep da IA.
    try {
      const nowIso = new Date().toISOString();
      const { data: activeCamp, error: lookupErr } = await admin
        .from("churn_campaigns")
        .select("id, status_winback, responded_at, campaign_lifecycle")
        .eq("phone", phone)
        .eq("campaign_lifecycle", "ativa")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (lookupErr) {
        console.error("[webhook] lookup churn_campaigns failed", { error: lookupErr.message, phone });
      }
      if (!activeCamp?.id) {
        console.log("[webhook] no active churn campaign for inbound", { phone });
      } else {
        const advance = new Set(["nao_acionado", "acionado", "sem_resposta"]);
        const patch: Record<string, any> = {
          ultimo_contato_em: nowIso,
          responded_at: (activeCamp as any).responded_at ?? nowIso,
        };
        if (advance.has((activeCamp as any).status_winback)) {
          patch.status_winback = "respondeu";
        }
        const { error: updErr } = await admin
          .from("churn_campaigns")
          .update(patch)
          .eq("id", activeCamp.id);
        if (updErr) {
          console.error("[webhook] failed to update status_winback", {
            error: updErr.message,
            campaignId: activeCamp.id,
            phone,
            patch,
          });
        } else {
          console.log("[webhook] churn_campaigns bumped", { campaignId: activeCamp.id, patch });
        }
        // Cliente respondeu a uma campanha de winback ativa → garante que a
        // conversa apareça na fila Comercial do K2Talks (somente quem
        // interagiu de fato, evitando lotar a fila com não-respondentes).
        if (conversationId) {
          await admin
            .from("whatsapp_conversations")
            .update({ queue_key: "comercial" })
            .eq("id", conversationId)
            .is("queue_key", null);
        }
      }
    } catch (e) {
      console.error("[webhook] failed to bump churn_campaigns on inbound:", {
        error: e instanceof Error ? e.message : String(e),
        stack: e instanceof Error ? e.stack : undefined,
        phone,
      });
    }

    // Atualiza imediatamente o alvo de Retenção Final (status=sent → responded)
    // para o card "Responderam" refletir a interação do cliente.
    try {
      const nowIso = new Date().toISOString();
      // Telefones na retencao_final_alvo podem estar com ou sem DDI 55.
      // Tentamos os dois formatos para casar com o phone normalizado do webhook.
      const phoneVariants = Array.from(
        new Set(
          [
            phone,
            phone.startsWith("55") ? phone.slice(2) : `55${phone}`,
          ].filter(Boolean),
        ),
      );
      const { data: alvoRet } = await admin
        .from("retencao_final_alvo")
        .select("id, status, responded_at")
        .in("phone", phoneVariants)
        .in("status", ["sent", "ready"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (alvoRet?.id) {
        await admin
          .from("retencao_final_alvo")
          .update({
            status: "responded",
            responded_at: (alvoRet as any).responded_at ?? nowIso,
            last_message_at: nowIso,
            conversation_id: conversationId,
          })
          .eq("id", alvoRet.id);
        console.log("[webhook] retencao_final_alvo marked responded", { id: alvoRet.id, phone });
      }
    } catch (e) {
      console.error("[webhook] failed to bump retencao_final_alvo on inbound:", {
        error: e instanceof Error ? e.message : String(e),
        phone,
      });
    }

    // Flag: quando o clique "Quero receber o PIX" já espelhou a mensagem
    // inbound no histórico K2Cob (antes dos outbounds, na ordem correta),
    // o mirror genérico abaixo deve pular para não duplicar.
    let k2cobPixInboundMirrored = false;

    // === Botões "Quero receber o PIX" / "Me envie o PIX e desbloquei minha conexão" (templates K2Cob D+2 / D+6 / D+7) ===
    // Identifica contrato via k2cob_contratos_alvo (pelo telefone), busca a
    // parcela em aberto mais antiga no IXC e envia o copia-e-cola. Se falhar,
    // alerta admins e faz handoff humano — NUNCA chuta código.
    try {
      const rawPix = text.trim().toLowerCase();
      const isPixReq =
        /quero\s*receber\s*o?\s*pix/.test(rawPix) ||
        /^(me\s*manda|envia|manda|enviar|mandar)\s*(o\s*)?pix/.test(rawPix) ||
        /desbloque[ia].*pix/.test(rawPix) ||
        /pix.*desbloque[ia]/.test(rawPix) ||
        rawPix === "pix" ||
        rawPix === "quero o pix" ||
        rawPix === "quero pix";

      // Guard: se já existe conversa K2Cob aberta com operador humano atribuído,
      // NÃO responde automaticamente. O atendente pode estar negociando valor
      // (ex.: desconto, isenção de juros) e o bot atravessaria a conversa
      // enviando o PIX com valor cheio.
      let humanAgentActive = false;
      if (isPixReq) {
        const phoneVariantsGuard = Array.from(
          new Set([phone, phone.replace(/^55/, ""), `55${phone.replace(/^55/, "")}`]),
        );
        const { data: humanConv } = await admin
          .from("k2cob_conversations")
          .select("id, assigned_to, status")
          .or(phoneVariantsGuard.map((p) => `phone.eq.${p}`).join(","))
          .not("assigned_to", "is", null)
          .not("status", "in", "(encerrada,aguardando)")
          .limit(1)
          .maybeSingle();
        if (humanConv?.assigned_to) {
          humanAgentActive = true;
          console.log("[webhook] pix auto-reply skipped — human agent in charge", {
            phone,
            conv_id: humanConv.id,
            assigned_to: humanConv.assigned_to,
          });
        }
      }

      if (isPixReq && !humanAgentActive) {
        const phoneVariants = Array.from(
          new Set([phone, phone.replace(/^55/, ""), `55${phone.replace(/^55/, "")}`]),
        );
        const last8 = phone.replace(/\D/g, "").slice(-8);
        const { data: alvo } = await admin
          .from("k2cob_contratos_alvo")
          .select("id, ixc_contract_id, ixc_client_id, client_name, phone, pix_emv, pix_valor, pix_vencimento, pix_titulo_id, pix_cached_at, status_internet")
          .or(phoneVariants.map((p) => `phone.eq.${p}`).concat([`phone.ilike.%${last8}`]).join(","))
          .limit(1)
          .maybeSingle();



        if (alvo?.ixc_contract_id) {
          // 1) tenta cache pré-gerado (válido se < 12h e já temos pix_emv).
          // 2) se cache vazio/stale, busca ao vivo no IXC (get_pix). A IXC
          //    responde rápido (<5s) e a maioria dos títulos K2Cob já tem
          //    cobrança PIX vinculada. Quando o título NÃO tem PIX vinculado
          //    (ex.: "Esse boleto não possui uma cobrança PIX vinculada"), o
          //    helper devolve ok=false e cai no handoff manual (fila normal).
          const cachedAt = (alvo as any).pix_cached_at
            ? new Date((alvo as any).pix_cached_at).getTime()
            : 0;
          const cacheFresh =
            !!(alvo as any).pix_emv &&
            cachedAt > 0 &&
            Date.now() - cachedAt < 12 * 60 * 60 * 1000;

          let result: { ok: boolean; code?: string; valor?: string; valorOriginal?: string; multa?: string; juros?: string; vencimento?: string; tituloId?: string; error?: string };
          if (cacheFresh) {
            const pixDetails: Partial<PixResult> = await fetchPixDetailsFromEmv((alvo as any).pix_emv).catch(() => ({}));
            result = {
              ok: true,
              code: (alvo as any).pix_emv,
              valor: pixDetails.valor ?? (alvo as any).pix_valor,
              valorOriginal: pixDetails.valorOriginal,
              multa: pixDetails.multa,
              juros: pixDetails.juros,
              vencimento: pixDetails.vencimento ?? (alvo as any).pix_vencimento,
              tituloId: (alvo as any).pix_titulo_id,
            };
            if (pixDetails.valor) {
              await admin
                .from("k2cob_contratos_alvo")
                .update({
                  pix_valor: pixDetails.valor,
                  pix_vencimento: pixDetails.vencimento ?? (alvo as any).pix_vencimento,
                  pix_cached_at: new Date().toISOString(),
                })
                .eq("id", (alvo as any).id);
            }
          } else {
            const ixcToken = Deno.env.get("DEVLEM1_API_TOKEN") || Deno.env.get("IXC_API_TOKEN") || Deno.env.get("IXC_TOKEN") || "";
            const ixcUser = Deno.env.get("IXC_ADMIN_USERNAME") || "";
            const ixcPass = Deno.env.get("IXC_ADMIN_PASSWORD") || "";
            const WA_TOKEN_EARLY = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
            const WA_PHONE_ID_EARLY = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
            const promisedTituloId = (alvo as any).pix_titulo_id
              ? String((alvo as any).pix_titulo_id)
              : "";
            // Retry: em caso de falha (tipicamente sessão IXC derrubada),
            // avisa o cliente "1 minutinho", relogga e tenta de novo, até 3
            // tentativas totais antes de derivar para atendente humano.
            const MAX_PIX_ATTEMPTS = 3;
            const RETRY_DELAY_MS = 8_000;
            let sessionCookie = "";
            result = { ok: false, error: "not_attempted" } as any;
            for (let attempt = 1; attempt <= MAX_PIX_ATTEMPTS; attempt++) {
              try {
                // 1) Se o disparo do template gravou um pix_titulo_id, honra ELE
                //    (consistência entre valor/venc do template e EMV entregue).
                //    Se o título já foi baixado (status != 'A'), cai no fallback.
                if (promisedTituloId) {
                  result = await fetchPixForTitle(ixcToken, promisedTituloId, sessionCookie ? { sessionCookie } : undefined);
                  if (!result.ok && result.error === "titulo_not_open") {
                    console.log("[webhook] pix_titulo_id promisso já baixado, fallback pro mais antigo", {
                      phone,
                      contract: (alvo as any).ixc_contract_id,
                      titulo: promisedTituloId,
                    });
                    result = await fetchPixForContract(ixcToken, (alvo as any).ixc_contract_id, sessionCookie ? { sessionCookie } : undefined);
                  }
                } else {
                  result = await fetchPixForContract(ixcToken, (alvo as any).ixc_contract_id, sessionCookie ? { sessionCookie } : undefined);
                }
              } catch (e) {
                result = { ok: false, error: `ixc_exception:${(e as Error).message}` };
              }

              if (result.ok && result.code) break;
              if (attempt >= MAX_PIX_ATTEMPTS) break;

              console.warn("[webhook] pix attempt failed, retrying", {
                phone,
                contract: (alvo as any).ixc_contract_id,
                attempt,
                error: result.error,
              });

              // Na 1ª falha, avisa o cliente para segurar um minutinho
              if (attempt === 1 && WA_TOKEN_EARLY && WA_PHONE_ID_EARLY) {
                try {
                  const firstName = String((alvo as any).client_name || "").split(/\s+/)[0] || "";
                  const waitMsg =
                    `Oi${firstName ? `, ${firstName}` : ""}! Me dá 1 minutinho enquanto eu gero seu *PIX atualizado*? 🙏`;
                  const wr = await fetch(`https://graph.facebook.com/v21.0/${WA_PHONE_ID_EARLY}/messages`, {
                    method: "POST",
                    headers: { Authorization: `Bearer ${WA_TOKEN_EARLY}`, "Content-Type": "application/json" },
                    body: JSON.stringify({
                      messaging_product: "whatsapp",
                      to: phone,
                      type: "text",
                      text: { body: waitMsg, preview_url: false },
                    }),
                  });
                  const wj = await wr.json().catch(() => ({}));
                  const wid = wj?.messages?.[0]?.id ?? null;
                  await admin.from("whatsapp_messages").insert({
                    conversation_id: conversationId,
                    role: "assistant",
                    content: waitMsg,
                    wa_message_id: wid,
                    metadata: { kind: "k2cob_pix_wait", attempt },
                  });
                } catch (e) {
                  console.warn("[webhook] pix wait msg failed:", e);
                }
              }

              // Renova a sessão IXC (causa mais comum das falhas)
              if (ixcUser && ixcPass) {
                try {
                  const login = await adminLogin(ixcUser, ixcPass);
                  sessionCookie = login.ok ? login.cookie : "";
                } catch { sessionCookie = ""; }
              }

              await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
            }

            // Atualiza cache do alvo (popula em sucesso; registra erro em falha)
            try {
              await admin
                .from("k2cob_contratos_alvo")
                .update({
                  pix_emv: result.ok ? (result.code ?? null) : null,
                  pix_valor: result.valor ?? (alvo as any).pix_valor ?? null,
                  pix_vencimento: result.vencimento ?? (alvo as any).pix_vencimento ?? null,
                  pix_titulo_id: result.tituloId ?? (alvo as any).pix_titulo_id ?? null,
                  pix_cached_at: new Date().toISOString(),
                  pix_last_error: result.ok ? null : (result.error ?? "unknown"),
                })
                .eq("ixc_contract_id", String((alvo as any).ixc_contract_id));
            } catch (e) {
              console.warn("[webhook] pix cache update failed:", (e as Error).message);
            }
          }


          const WA_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
          const WA_PHONE_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");

          let replyText: string;
          let pixCodeText: string | null = null;
          let handoffOnFail = false;

          if (result.ok && result.code) {
            const firstName = String((alvo as any).client_name || "").split(/\s+/)[0] || "tudo bem";
            const encargos = [
              result.valorOriginal ? `orig. R$${result.valorOriginal}` : null,
              result.multa && result.multa !== "0,00" ? `multa R$${result.multa}` : null,
              result.juros && result.juros !== "0,00" ? `juros R$${result.juros}` : null,
            ].filter(Boolean).join(" + ");
            const isBloqueado = (alvo as any).status_internet === "CA";
            pixCodeText = String(result.code).replace(/`/g, "").trim();
            replyText =
              `Aqui está, ${firstName}! 💙\n\n` +
              `*PIX (copia e cola)* — Valor atualizado R$${result.valor}${encargos ? ` (${encargos})` : ""} · Venc. ${result.vencimento}\n` +
              `Beneficiário: K2 Network\n\n` +
              `Vou te enviar o código PIX na próxima mensagem para ficar fácil de copiar.\n\n` +
              `Depois é só colar no app do seu banco, na opção *Pix Copia e Cola*.` +
              (isBloqueado ? ` A reativação é automática assim que o pagamento for identificado. 🙏` : "");
          } else {
            handoffOnFail = true;
            const firstName = String((alvo as any).client_name || "").split(/\s+/)[0] || "";
            replyText =
              `Oi${firstName ? `, ${firstName}` : ""}! 💙\n` +
              `Vou te transferir agora para um atendente da K2 enviar o seu *PIX atualizado* em instantes. ` +
              `Pode aguardar nesse mesmo chat, tá bom? 🙏`;
            // Push individual de "cliente pediu PIX" foi desativado.
            // Eventos entram no resumo horário enviado por k2cob-hourly-summary.
            // Cópia aos masters inscritos em K2Cob (ai_help)
            fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-master`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
              },
              body: JSON.stringify({
                kind: "k2cob_ai_help",
                message:
                  `🤖 *K2Cob — Isabela pediu ajuda*\n\n` +
                  `Cliente: ${(alvo as any).client_name || phone}\n` +
                  `Contrato: ${(alvo as any).ixc_contract_id}\n` +
                  `Tel: ${phone}\n\n` +
                  `Motivo: falha ao gerar PIX automático. Enviar PIX manualmente pelo K2Cob.`,
                phone,
                client_name: (alvo as any).client_name ?? null,
                meta: { contract_id: (alvo as any).ixc_contract_id },
              }),
            }).catch((e) => console.warn("notify-master k2cob_ai_help failed:", e));
          }


          let waId: string | null = null;
          let pixWaId: string | null = null;
          if (WA_TOKEN && WA_PHONE_ID) {
            try {
              const r = await fetch(`https://graph.facebook.com/v21.0/${WA_PHONE_ID}/messages`, {
                method: "POST",
                headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
                body: JSON.stringify({
                  messaging_product: "whatsapp",
                  to: phone,
                  type: "text",
                  text: { body: replyText, preview_url: false },
                }),
              });
              const j = await r.json().catch(() => ({}));
              waId = j?.messages?.[0]?.id ?? null;
              if (r.ok && pixCodeText) {
                const pixResponse = await fetch(`https://graph.facebook.com/v21.0/${WA_PHONE_ID}/messages`, {
                  method: "POST",
                  headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
                  body: JSON.stringify({
                    messaging_product: "whatsapp",
                    to: phone,
                    type: "text",
                    text: { body: pixCodeText, preview_url: false },
                  }),
                });
                const pixJson = await pixResponse.json().catch(() => ({}));
                pixWaId = pixJson?.messages?.[0]?.id ?? null;
              }
            } catch (e) {
              console.warn("[webhook] pix reply send failed:", e);
            }
          }
          if (pixCodeText && !pixWaId) {
            handoffOnFail = true;
            await notifyAdminsPush({
              title: "K2Cob: falha ao enviar código PIX",
              body: `${(alvo as any).client_name || phone} · contrato ${(alvo as any).ixc_contract_id} — enviar PIX manualmente`,
              dedupeKey: `k2cob-pix-send-failed:${(alvo as any).ixc_contract_id}`,
              url: "/k2cob",
            }).catch(() => {});
          }

          // Mirror em whatsapp_messages
          await admin.from("whatsapp_messages").insert({
            conversation_id: conversationId,
            role: "assistant",
            content: pixCodeText ? `${replyText}\n\n${pixCodeText}` : replyText,
            wa_message_id: waId,
            metadata: {
              kind: "k2cob_pix_reply",
              ok: result.ok,
              titulo_id: result.tituloId ?? null,
              error: result.error ?? null,
              pix_wa_message_id: pixWaId,
            },
          });

          // Mirror em k2cob_messages — cria/reabre conversa K2Cob se preciso
          // e, em caso de handoff, garante que entre na FILA dos atendentes
          // (status='aguardando', assigned_to=null).
          //
          // Pilot K2Cob: quando o cliente CLICA em "Quero receber o PIX" e o
          // bot envia o EMV com sucesso, marcamos os primeiros 20 globais com
          // origem='click_pix_pilot' p/ validar pré-cache + watcher.
          try {
            let { data: kconv } = await admin
              .from("k2cob_conversations")
              .select("id, status, assigned_to, origem")
              .eq("phone", phone)
              .order("last_message_at", { ascending: false, nullsFirst: false })
              .limit(1)
              .maybeSingle();

            // Calcula se ainda há cota de pilot (mantém 40 ATIVAS no card
            // "Aguardando pagamento"). Slots liberados quando conversas são
            // encerradas; promote-eligible (cron) e este webhook preenchem.
            let isPilot = false;
            if (result.ok && result.code && !handoffOnFail) {
              const { count: pilotCount } = await admin
                .from("k2cob_conversations")
                .select("id", { count: "exact", head: true })
                .eq("origem", "click_pix_pilot")
                .eq("status", "aguardando_pagamento");
              isPilot = Number(pilotCount ?? 0) < 40;
            }

            if (!kconv?.id && (handoffOnFail || (result.ok && result.code))) {
              const initialStatus = handoffOnFail ? "aguardando" : "aguardando_pagamento";
              const newOrigem = !handoffOnFail && isPilot ? "click_pix_pilot" : null;
              const { data: inserted } = await admin
                .from("k2cob_conversations")
                .insert({
                  phone,
                  ixc_client_id: (alvo as any).ixc_client_id ?? null,
                  ixc_contract_id: String((alvo as any).ixc_contract_id ?? ""),
                  client_name: (alvo as any).client_name ?? null,
                  status: initialStatus,
                  last_inbound_at: new Date().toISOString(),
                  last_message_at: new Date().toISOString(),
                  unread_count: handoffOnFail ? 1 : 0,
                  pix_sent_at: !handoffOnFail ? new Date().toISOString() : null,
                  pix_titulo_id: !handoffOnFail ? (result.tituloId ?? null) : null,
                  ...(newOrigem ? { origem: newOrigem } : {}),
                })
                .select("id, status, assigned_to, origem")
                .maybeSingle();
              kconv = inserted ?? null;

              // Importa histórico (últimos 7 dias) da conversa do bot K2Cob → fila humana
              if (kconv?.id) {
                try {
                  await admin.rpc("k2cob_import_history", {
                    _conversation_id: kconv.id,
                    _phone: phone,
                    _origin: "k2cob_bot",
                    _days: 7,
                  });
                } catch (e) {
                  console.warn("[webhook] k2cob import history failed:", e);
                }
              }
            }


            if (kconv?.id) {
              // 1) Espelha primeiro a MENSAGEM INBOUND do cliente (o clique "Quero
              //    receber o PIX") para o histórico ficar na ordem correta:
              //    cliente clicou → IA respondeu → código PIX. Sem isso, o
              //    supervisor abria o card e via só os outbounds, sem entender
              //    o que o cliente disse.
              const inboundCreatedAt = new Date().toISOString();
              const { error: inboundMirrorErr } = await admin.from("k2cob_messages").insert({
                conversation_id: kconv.id,
                direction: "inbound",
                body: text,
                wa_message_id: (messageMetadata as any)?.message_id ?? null,
                wa_status: "delivered",
                created_at: inboundCreatedAt,
              } as any);
              if (inboundMirrorErr) {
                console.error("[webhook] k2cob inbound mirror failed:", inboundMirrorErr);
              }
              k2cobPixInboundMirrored = true;

              // 2) Outbounds (texto + código PIX) com timestamps posteriores
              //    para garantir a ordenação correta no histórico.
              const outboundBaseTs = Date.now() + 1;
              const outboundMessages: any[] = [
                {
                  conversation_id: kconv.id,
                  direction: "outbound",
                  body: replyText,
                  wa_message_id: waId,
                  wa_status: waId ? "sent" : "failed",
                  created_at: new Date(outboundBaseTs).toISOString(),
                },
              ];
              if (pixCodeText) {
                outboundMessages.push({
                  conversation_id: kconv.id,
                  direction: "outbound",
                  body: pixCodeText,
                  wa_message_id: pixWaId,
                  wa_status: pixWaId ? "sent" : "failed",
                  created_at: new Date(outboundBaseTs + 1).toISOString(),
                });
              }
              await admin.from("k2cob_messages").insert(outboundMessages);
              const convPatch: Record<string, unknown> = {
                last_message_at: new Date().toISOString(),
              };
              if (handoffOnFail) {
                // Devolve pra fila: limpa atribuição e marca como aguardando
                convPatch.status = "aguardando";
                convPatch.assigned_to = null;
                convPatch.assigned_at = null;
                convPatch.closed_at = null;
                convPatch.last_inbound_at = new Date().toISOString();
              } else if (result.ok && result.code && !handoffOnFail) {
                // PIX enviado automaticamente pelo bot — entra no card "Aguardando pagamento"
                convPatch.status = "aguardando_pagamento";
                convPatch.pix_sent_at = new Date().toISOString();
                convPatch.pix_titulo_id = result.tituloId ?? null;
                convPatch.payment_confirmed_at = null;
                // Pilot tag (só se ainda há cota e a conversa não tem origem fixa)
                if (isPilot && !(kconv as any)?.origem) {
                  convPatch.origem = "click_pix_pilot";
                }
              }
              await admin
                .from("k2cob_conversations")
                .update(convPatch)
                .eq("id", kconv.id);
              // Limpa telemetria de checagem (novo ciclo de PIX) — fora do realtime
              if (result.ok && result.code && !handoffOnFail) {
                await admin
                  .from("k2cob_payment_checks")
                  .delete()
                  .eq("conversation_id", kconv.id);
              }
            }
          } catch (e) {
            console.warn("[webhook] k2cob mirror/enqueue failed:", e);
          }

          if (handoffOnFail) {
            await admin
              .from("whatsapp_conversations")
              .update({ human_handoff: true, status: "open" })
              .eq("id", conversationId);
          }


          return new Response(
            JSON.stringify({ ok: true, k2cob_pix: result.ok, conversation_id: conversationId }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
      }
    } catch (e) {
      console.warn("[webhook] k2cob pix handling failed:", e);
    }

    // === Botão "Obrigado, vou pagar por outro meio" (template K2Cob D+7) ===
    // Cliente confirma que vai pagar por outro canal (não PIX). Oferece
    // desbloqueio de confiança e orienta sobre reativação automática.
    try {
      const rawPay = text.trim().toLowerCase();
      const isOtherPay =
        /obrigad[o,a].*vou\s*pagar/.test(rawPay) ||
        /vou\s*pagar.*outro\s*meio/.test(rawPay) ||
        /pagar\s*por\s*outro/.test(rawPay) ||
        rawPay === "obrigado, vou pagar por outro meio" ||
        rawPay === "pagar por outro meio";

      if (isOtherPay) {
        const phoneVariants = Array.from(
          new Set([phone, phone.replace(/^55/, ""), `55${phone.replace(/^55/, "")}`]),
        );
        const last8 = phone.replace(/\D/g, "").slice(-8);
        const { data: alvo } = await admin
          .from("k2cob_contratos_alvo")
          .select("id, client_name, pix_valor, pix_vencimento")
          .or(phoneVariants.map((p) => `phone.eq.${p}`).concat([`phone.ilike.%${last8}`]).join(","))
          .limit(1)
          .maybeSingle();

        const firstName = String((alvo as any)?.client_name || "").split(/\s+/)[0] || "tudo bem";
        const valor = (alvo as any)?.pix_valor || "";
        const vencimento = (alvo as any)?.pix_vencimento || "";

        const replyText =
          `Perfeito, ${firstName}! 🙏\n\n` +
          `O *desbloqueio de confiança* pode ser ativado agora mesmo — sua conexão fica liberada temporariamente enquanto seu pagamento é processado. ` +
          `Assim que identificarmos a quitação${valor ? ` de R$${valor}` : ""}${vencimento ? ` (venc. ${vencimento})` : ""}, tudo volta ao normal automaticamente.\n\n` +
          `Se precisar de ajuda com a 2ª via ou tiver qualquer dúvida, é só chamar!`;

        const WA_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
        const WA_PHONE_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");

        let waId: string | null = null;
        if (WA_TOKEN && WA_PHONE_ID) {
          try {
            const r = await fetch(`https://graph.facebook.com/v21.0/${WA_PHONE_ID}/messages`, {
              method: "POST",
              headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
              body: JSON.stringify({
                messaging_product: "whatsapp",
                to: phone,
                type: "text",
                text: { body: replyText, preview_url: false },
              }),
            });
            const j = await r.json().catch(() => ({}));
            waId = j?.messages?.[0]?.id ?? null;
          } catch (e) {
            console.warn("[webhook] other-pay reply send failed:", e);
          }
        }

        // Mirror em whatsapp_messages
        await admin.from("whatsapp_messages").insert({
          conversation_id: conversationId,
          role: "assistant",
          content: replyText,
          wa_message_id: waId,
          metadata: {
            kind: "k2cob_other_pay_reply",
            alvo_id: (alvo as any)?.id ?? null,
          },
        });

        // Mirror em k2cob_messages
        try {
          const { data: kconv } = await admin
            .from("k2cob_conversations")
            .select("id")
            .eq("phone", phone)
            .order("last_message_at", { ascending: false, nullsFirst: false })
            .limit(1)
            .maybeSingle();
          if (kconv?.id) {
            await admin.from("k2cob_messages").insert({
              conversation_id: kconv.id,
              direction: "outbound",
              body: replyText,
              wa_message_id: waId,
              wa_status: waId ? "sent" : "failed",
            });
            await admin
              .from("k2cob_conversations")
              .update({ last_message_at: new Date().toISOString() })
              .eq("id", kconv.id);
          }
        } catch (e) {
          console.warn("[webhook] k2cob other-pay mirror failed:", e);
        }

        return new Response(
          JSON.stringify({ ok: true, k2cob_other_pay: true, conversation_id: conversationId }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
    } catch (e) {
      console.warn("[webhook] k2cob other-pay handling failed:", e);
    }

    // === Botões da campanha "Assinatura 72h+" (template renov_ia_assinatura_72h) ===
    // Botões: "Assinar Agora" | "Não quero o presente"
    // - Assinar Agora → passa a Cecília com contexto de assinatura (passo-a-passo)
    // - Não quero → agradece + contatos + reverte plano no IXC + cool 120d + encerra
    try {
      const rawNormA = text.trim().toLowerCase();
      const isAssinarAgora = /(assinar\s*agora|✍️?\s*assinar|quero\s*assinar|vou\s*assinar)/.test(rawNormA);
      // Recusa: cobre botão ("Não quero o presente") + texto livre.
      // Ex.: "não vou assinar", "não quero mais megas", "não quero contrato",
      // "não quero renovar", "não quero assinar", "não me interessa esse presente".
      const isRecusaPresente = /(n[aã]o\s*quero\s*o?\s*presente|n[aã]o\s*quero\s*presente|recusar?\s*(o\s*)?presente|dispenso\s*o?\s*presente|n[aã]o\s*aceito\s*o?\s*presente|n[aã]o\s*(vou|quero|desejo|pretendo|posso)\s*assinar|n[aã]o\s*quero\s*(mais\s*)?(megas?|mais\s*mega|internet\s*mais\s*r[aá]pida|upgrade|mudar\s*(de\s*)?plano|contrato|renovar|mais\s*um\s*ano|fidelidade)|n[aã]o\s*me\s*interessa\s*(esse|o)?\s*presente|n[aã]o\s*quero\s*ganhar\s*(o\s*)?presente)/.test(rawNormA);


      if (isAssinarAgora || isRecusaPresente) {
        const phoneVariants = Array.from(new Set([phone, phone.replace(/^55/, ""), `55${phone.replace(/^55/, "")}`]));
        const sixtyDaysAgo = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();
        const { data: outreach } = await admin
          .from("renovacao_outreach")
          .select("id, renovacao_id, ixc_contrato_id")
          .in("phone", phoneVariants)
          .gte("sent_at", sixtyDaysAgo)
          .order("sent_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        const nowIso = new Date().toISOString();
        const SB_URL = Deno.env.get("SUPABASE_URL")!;
        const SB_SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
        const WA_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
        const WA_PHONE_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
        const button = isAssinarAgora ? "assinar_agora" : "recusa_presente";

        if (outreach?.id) {
          await admin.from("renovacao_outreach").update({
            status: "replied", replied_at: nowIso, button_clicked: button,
          }).eq("id", outreach.id);
        }

        if (isAssinarAgora) {
          // Passa pra Cecília com contexto claro — ela orienta passo-a-passo
          try {
            await fetch(`${SB_URL}/functions/v1/renovacao-ai-respond`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${SB_SR}` },
              body: JSON.stringify({
                conversation_id: conversationId,
                phone,
                user_text: "[BOTÃO] Assinar Agora — quero passo-a-passo para assinar o contrato do meu presente de +100 Mega.",
              }),
            });
          } catch (e) { console.warn("[webhook] cecilia (assinar_agora) falhou:", e); }

          if (outreach?.renovacao_id) {
            await admin.from("contratos_renovacao")
              .update({ status_negociacao: "em_negociacao", ultimo_contato_at: nowIso })
              .eq("id", outreach.renovacao_id);
          }
          return new Response(JSON.stringify({ ok: true, assinatura_button: button, conversation_id: conversationId }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
        }

        // === Recusa: "Não quero o presente" ===
        // 1) Agradece + reforça gratidão + números de contato
        const contatos = "Suporte: (85) 3333-2000\nWhatsApp central: (85) 98111-2000\nCentral do assinante: https://sistemak2.com.br/central_assinante_web/login";
        const replyText = `Tudo bem 💙 Agradecemos muito por confiar na K2 Network! Ficamos gratos por te ter em nossa base há tanto tempo.\n\nCaso precise de qualquer coisa, é só nos chamar:\n\n${contatos}\n\nMuito obrigado! 🙏`;

        try {
          if (WA_TOKEN && WA_PHONE_ID) {
            await fetch(`https://graph.facebook.com/v21.0/${WA_PHONE_ID}/messages`, {
              method: "POST",
              headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
              body: JSON.stringify({ messaging_product: "whatsapp", to: phone, type: "text", text: { body: replyText, preview_url: false } }),
            });
            await admin.from("whatsapp_messages").insert({
              conversation_id: conversationId, role: "assistant", content: replyText,
              metadata: { kind: "renovacao_recusa_presente", outreach_id: outreach?.id || null },
            });
          }
        } catch (e) { console.warn("[webhook] recusa_presente reply failed:", e); }

        // 2) Reverte plano no IXC (só se houver snapshot 'before')
        let revertResult: any = { skipped: true };
        const ixcId = outreach?.ixc_contrato_id
          ? String(outreach.ixc_contrato_id)
          : null;
        if (ixcId) {
          try {
            const r = await fetch(`${SB_URL}/functions/v1/renovacao-ixc-revert-contract`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${SB_SR}` },
              body: JSON.stringify({ ixc_contrato_id: ixcId, reason: "cliente_recusou_presente_botao" }),
            });
            revertResult = await r.json().catch(() => ({ ok: false }));
          } catch (e) {
            console.warn("[webhook] revert-contract falhou:", e);
            revertResult = { ok: false, error: String((e as any)?.message || e) };
          }
        }

        // 3) Marca contrato: recusa + cooldown 120d + encerra IA
        //    Usa "recusou_renovar" (enum válido). Antes tinha "encerrado", que
        //    era rejeitado pelo Postgres e derrubava a UPDATE inteira em
        //    silêncio (sem .select() não víamos o erro), deixando
        //    assinatura_recusada_at/cooldown/proxima_tentativa NULL.
        let contratoUpdateOk = false;
        if (outreach?.renovacao_id) {
          const cooldownUntil = new Date(Date.now() + 120 * 24 * 60 * 60 * 1000).toISOString();
          const { data: updRows, error: updErr } = await admin
            .from("contratos_renovacao")
            .update({
              status_negociacao: "recusou_renovar",
              assinatura_recusada_at: nowIso,
              renovacao_cooldown_until: cooldownUntil,
              proxima_tentativa_at: cooldownUntil,
              ultimo_contato_at: nowIso,
            })
            .eq("id", outreach.renovacao_id)
            .select("id");
          if (updErr) {
            console.error("[webhook][recusa_presente] contratos_renovacao update falhou",
              { renovacao_id: outreach.renovacao_id, error: updErr.message, details: (updErr as any).details, hint: (updErr as any).hint });
          } else if (!updRows?.length) {
            console.warn("[webhook][recusa_presente] contratos_renovacao update 0 linhas",
              { renovacao_id: outreach.renovacao_id });
          } else {
            contratoUpdateOk = true;
            console.info("[webhook][recusa_presente] contrato marcado recusou_renovar",
              { renovacao_id: outreach.renovacao_id, cooldown_until: cooldownUntil });
          }
        } else {
          console.warn("[webhook][recusa_presente] outreach sem renovacao_id — contrato não marcado",
            { outreach_id: outreach?.id, phone });
        }

        // 4) Programa reabordagem em 120d no calendário de dispatch
        try {
          const in120 = new Date(Date.now() + 120 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
          const { error: carryErr } = await admin.from("dispatch_calendar_lead_carryover").insert({
            campaign_key: "renovacao",
            lead_ref: ixcId || phone,
            from_date: nowIso.slice(0, 10),
            to_date: in120,
            reason: "recusou_presente_cool_120d",
            mailling: { source: "renov_ia_assinatura_72h_recusa", phone, outreach_id: outreach?.id || null },
          });
          if (carryErr) {
            console.error("[webhook][recusa_presente] carryover 120d insert falhou",
              { lead_ref: ixcId || phone, error: carryErr.message, details: (carryErr as any).details });
          }
        } catch (e) { console.warn("[webhook] carryover 120d insert falhou:", e); }

        // 5) Encerra conversa (fecha a IA)
        try {
          const { error: convErr } = await admin.from("whatsapp_conversations").update({
            status: "closed",
            outcome: "renovacao_recusa_presente",
            closed_at: nowIso,
            closing_note: "Cliente recusou o presente de +100 Mega. Cooldown 120d.",
            updated_at: nowIso,
          }).eq("id", conversationId);
          if (convErr) console.error("[webhook][recusa_presente] close conversation falhou", { conversationId, error: convErr.message });
        } catch {}



        return new Response(JSON.stringify({
          ok: true, assinatura_button: button, conversation_id: conversationId,
          revert: revertResult, cooldown_days: 120, contrato_update_ok: contratoUpdateOk,
        }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }

    } catch (e) {
      console.warn("[webhook] assinatura_72h button handling failed:", e);
    }


    // === Botões da campanha de Renovação (template renovacao_presente_mega_v1) ===
    // Botões: "Quero meu presente" | "Falar com atendente" | "Agora não"
    // - 1+2 → encerra IA, roteia para fila Renovação (persona Cecilia) em K2Talks
    // - "Agora não" → reagenda nova tentativa em 60 dias
    try {
      const rawNorm = text.trim().toLowerCase();
      const isPresente = /(quero\s*meu\s*presente|🎁\s*quero|meu\s*presente|quero\s*o\s*presente|aceito\s*o\s*presente|quero\s*ganhar)/.test(rawNorm);
      const isAtendenteRenov = /(falar\s*com\s*atendente|👨‍?💼?\s*falar|atendente|quero\s*falar)/.test(rawNorm);
      const isAgoraNao = /(agora\s*n[aã]o|🙅\s*agora|n[aã]o\s*tenho\s*interesse|sem\s*interesse|fica\s*pra\s*depois|talvez\s*depois)/.test(rawNorm);

      if (isPresente || isAtendenteRenov || isAgoraNao) {
        // Correlaciona com o último outreach de renovação para este telefone (últimos 30 dias).
        const phoneVariants = Array.from(
          new Set([phone, phone.replace(/^55/, ""), `55${phone.replace(/^55/, "")}`]),
        );
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
        const { data: outreach } = await admin
          .from("renovacao_outreach")
          .select("id, renovacao_id, ixc_contrato_id")
          .in("phone", phoneVariants)
          .in("status", ["sent", "delivered", "read"])
          .gte("sent_at", thirtyDaysAgo)
          .order("sent_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (outreach?.id) {
          const nowIso = new Date().toISOString();
          const button = isPresente ? "presente" : isAtendenteRenov ? "atendente" : "agora_nao";

          await admin.from("renovacao_outreach").update({
            status: "replied",
            replied_at: nowIso,
            button_clicked: button,
          }).eq("id", outreach.id);

          const AI_ON = (Deno.env.get("RENOVACAO_AI_ENABLED") || "").toLowerCase() === "true";
          let replyText = "";
          let aiHandled = false;

          if (isPresente || isAtendenteRenov) {
            if (AI_ON) {
              // Cecília IA assume direto. Não envia texto estático aqui — a função
              // gera a primeira mensagem (pedido de CPF) e já registra/encaminha.
              try {
                const SB_URL = Deno.env.get("SUPABASE_URL")!;
                const SB_SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
                const r = await fetch(`${SB_URL}/functions/v1/renovacao-ai-respond`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json", Authorization: `Bearer ${SB_SR}` },
                  body: JSON.stringify({
                    conversation_id: conversationId,
                    phone,
                    user_text: isPresente ? "[BOTÃO] Quero meu presente" : "[BOTÃO] Falar com atendente",
                  }),
                });
                const j = await r.json().catch(() => ({}));
                aiHandled = !!j?.ok && j?.action !== "handoff";
                if (!aiHandled) {
                  await updateRenovConvSafe(admin, conversationId, { wantHandoff: true });
                  humanHandoff = true;
                }
              } catch (e) {
                console.warn("[webhook] cecilia ai (button) falhou:", e);
                await updateRenovConvSafe(admin, conversationId, { wantHandoff: true });
                humanHandoff = true;
              }
              if (outreach.renovacao_id) {
                await admin.from("contratos_renovacao")
                  .update({ status_negociacao: "em_negociacao", ultimo_contato_at: nowIso })
                  .eq("id", outreach.renovacao_id);
              }
            } else {
              // Fallback: handoff humano clássico
              await updateRenovConvSafe(admin, conversationId, { wantHandoff: true });
              humanHandoff = true;

              if (outreach.renovacao_id) {
                await admin
                  .from("contratos_renovacao")
                  .update({ status_negociacao: "em_negociacao", ultimo_contato_at: nowIso })
                  .eq("id", outreach.renovacao_id);
              }

              replyText = isPresente
                ? "Que ótimo! 🎉 Já estou chamando uma especialista da nossa equipe de renovação pra ativar seu presente de +100 Mega. Em instantes alguém te responde por aqui 💙"
                : "Beleza! 👨‍💼 Já estou direcionando seu atendimento pra equipe de renovação. Em instantes alguém te chama por aqui!";
            }
          } else {
            // Agora não → reagenda para +60 dias
            if (outreach.renovacao_id) {
              const proxima = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000).toISOString();
              await admin
                .from("contratos_renovacao")
                .update({
                  status_negociacao: "aguardando_novo_contato",
                  proxima_tentativa_at: proxima,
                  ultimo_contato_at: nowIso,
                })
                .eq("id", outreach.renovacao_id);
            }
            replyText = "Tudo bem! 🙏 Vou guardar essa conversa e volto a te procurar mais pra frente com novidades. Se mudar de ideia, é só me chamar por aqui. Até logo! 💙";
          }

          // Skip envio estático se a IA já respondeu
          if (aiHandled) replyText = "";


          // Envia resposta automática (janela 24h aberta pela resposta do cliente)
          try {
            const WA_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
            const WA_PHONE_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
            if (WA_TOKEN && WA_PHONE_ID && replyText) {
              await fetch(`https://graph.facebook.com/v21.0/${WA_PHONE_ID}/messages`, {
                method: "POST",
                headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
                body: JSON.stringify({ messaging_product: "whatsapp", to: phone, type: "text", text: { body: replyText } }),
              });
              await admin.from("whatsapp_messages").insert({
                conversation_id: conversationId,
                role: "assistant",
                content: replyText,
                metadata: { kind: "renovacao_button_reply", button, outreach_id: outreach.id },
              });
            }
          } catch (e) {
            console.warn("[webhook] renovacao reply send failed:", e);
          }

          // Não dispara IA — interação encerrada por botão
          return new Response(
            JSON.stringify({ ok: true, renovacao_button: button, conversation_id: conversationId }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
      }
    } catch (e) {
      console.warn("[webhook] renovacao button handling failed:", e);
    }

    // === Resposta em TEXTO LIVRE durante janela de campanha de Renovação ===
    // Se houve outreach de renovação recente (≤7 dias) e o cliente NÃO clicou
    // em nenhum botão, NÃO podemos deixar a IA Elis (win-back) assumir — ela
    // trataria um cliente ATIVO como ex-cliente. Roteia direto pra fila
    // Renovação (persona Cecilia) e encerra a IA.
    try {
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const phoneVariants = Array.from(
        new Set([phone, phone.replace(/^55/, ""), `55${phone.replace(/^55/, "")}`]),
      );
      const { data: recentRenov } = await admin
        .from("renovacao_outreach")
        .select("id, renovacao_id, sent_at")
        .in("phone", phoneVariants)
        .in("status", ["sent", "delivered", "read", "replied"])
        .gte("sent_at", sevenDaysAgo)
        .order("sent_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      // Sinal adicional: reengajamento recente da Cecília (últimas 72h) mesmo
      // sem outreach <7d. `renovacao-ai-reengajar` grava apenas em
      // whatsapp_messages com metadata.kind='renovacao_ai_reengajamento'; sem
      // esse sinal o guard falha e a resposta cai na persona Isabela (K2Cob),
      // quebrando a conversa (Cecília → Isabela na mesma thread).
      let recentReengaj = false;
      if (!recentRenov?.id && conversationId) {
        try {
          const seventyTwoHoursAgo = new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString();
          const { data: reengRow } = await admin
            .from("whatsapp_messages")
            .select("id")
            .eq("conversation_id", conversationId)
            .eq("role", "assistant")
            .gte("created_at", seventyTwoHoursAgo)
            .contains("metadata", { kind: "renovacao_ai_reengajamento" })
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          recentReengaj = !!reengRow?.id;
        } catch (e) {
          console.warn("[webhook] check recent reengajamento failed:", e);
        }
      }

      // Guarda: se um humano já finalizou uma conversa de renovação deste
      // telefone APÓS o disparo do outreach, não reativar a Cecília. O agente
      // encerrou o atendimento intencionalmente — qualquer "Obrigado"/"OK"
      // posterior do cliente não deve reabrir o fluxo da IA.
      let renovEncerradaPorHumano = false;
      if (recentRenov?.id) {
        try {
          const { data: lastClosed } = await admin
            .from("whatsapp_conversations")
            .select("id, status, outcome, updated_at")
            .eq("phone", phone)
            .in("status", ["closed", "encerrada", "encerrado", "finalizado", "finalizada"])
            .gte("updated_at", recentRenov.sent_at)
            .order("updated_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          // outcomes automáticos do fluxo Renov_IA NÃO contam como "encerrado por humano" —
          // o cliente respondendo ao template deve reabrir e a Cecília voltar a atender.
          const AUTO_OUTCOMES = new Set(["devolvido_mailing", "encerrado_sem_interacao"]);
          renovEncerradaPorHumano = !!lastClosed?.id && !AUTO_OUTCOMES.has(String(lastClosed?.outcome ?? ""));
        } catch (e) {
          console.warn("[webhook] check renov closed by human failed:", e);
        }
        if (renovEncerradaPorHumano) {
          console.log("[webhook] renovacao freetext IGNORADO — conversa já encerrada por humano", { phone, conversationId });
          return new Response(
            JSON.stringify({ ok: true, renovacao_skipped: "closed_by_human", conversation_id: conversationId }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
      }

      if (recentRenov?.id || recentReengaj) {
        const nowIso = new Date().toISOString();
        const AI_ON = (Deno.env.get("RENOVACAO_AI_ENABLED") || "").toLowerCase() === "true";

        if (recentRenov?.id) {
          await admin.from("renovacao_outreach").update({
            status: "replied",
            replied_at: nowIso,
          }).eq("id", recentRenov.id);

          if (recentRenov.renovacao_id) {
            await admin
              .from("contratos_renovacao")
              .update({ status_negociacao: "em_negociacao", ultimo_contato_at: nowIso })
              .eq("id", recentRenov.renovacao_id);
          }
        }

        if (AI_ON) {
          // Mensagem inbound já foi persistida acima (uma única vez, com wa_message_id).
          // Apenas chama a IA Cecília para responder.


          try {
            const SB_URL = Deno.env.get("SUPABASE_URL")!;
            const SB_SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
            const r = await fetch(`${SB_URL}/functions/v1/renovacao-ai-respond`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${SB_SR}` },
              body: JSON.stringify({ conversation_id: conversationId, phone, user_text: text }),
            });
            const j = await r.json().catch(() => ({}));
            console.log("[webhook] cecilia ai (freetext) →", { action: j?.action, used_tools: (j?.used_tools ?? []).map((t: any) => t.tool) });
          } catch (e) {
            console.warn("[webhook] cecilia ai (freetext) falhou:", e);
            await updateRenovConvSafe(admin, conversationId, { wantHandoff: true });
            humanHandoff = true;
          }

          return new Response(
            JSON.stringify({ ok: true, renovacao_ai_freetext: true, conversation_id: conversationId }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }

        // Fallback: handoff humano clássico (AI desligada)
        await updateRenovConvSafe(admin, conversationId, { wantHandoff: true });
        humanHandoff = true;

        const replyText = "Recebi sua mensagem! 💙 Já estou chamando uma especialista da nossa equipe de renovação pra te atender por aqui. Só um instante!";
        try {
          const WA_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
          const WA_PHONE_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
          if (WA_TOKEN && WA_PHONE_ID) {
            await fetch(`https://graph.facebook.com/v21.0/${WA_PHONE_ID}/messages`, {
              method: "POST",
              headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
              body: JSON.stringify({ messaging_product: "whatsapp", to: phone, type: "text", text: { body: replyText } }),
            });
            await admin.from("whatsapp_messages").insert({
              conversation_id: conversationId,
              role: "assistant",
              content: replyText,
              metadata: { kind: "renovacao_freetext_handoff", outreach_id: recentRenov.id },
            });
          }
        } catch (e) {
          console.warn("[webhook] renovacao freetext reply send failed:", e);
        }

        console.log("[webhook] renovacao freetext → handoff Cecilia (humano)", { conversationId, outreachId: recentRenov.id });
        return new Response(
          JSON.stringify({ ok: true, renovacao_freetext_handoff: true, conversation_id: conversationId }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

    } catch (e) {
      console.warn("[webhook] renovacao freetext handoff failed:", e);
    }



    // === Botões de antecipação (template agenda_antecipacao) ===

    try {
      const rawNorm = text.trim().toLowerCase();
      // Aceita payloads exatos dos quick-reply OU heurística pelo título do botão
      const isAntSim =
        rawNorm === "antecipar_sim" ||
        /(quero\s*antecipar|sim,?\s*antecipar|✅\s*antecipar|antecipar\s*amanh|^antecipar\b)/.test(rawNorm);
      const isAntNao =
        rawNorm === "antecipar_nao" ||
        /(n[aã]o,?\s*manter|manter\s*(o\s*)?agendamento|❌\s*manter|n[aã]o\s*antecipar|n[aã]o\s*quero\s*antecipar)/.test(rawNorm);

      if (isAntSim || isAntNao) {
        const phoneVariants = Array.from(
          new Set([phone, phone.replace(/^55/, ""), `55${phone.replace(/^55/, "")}`]),
        );
        const { data: ant } = await admin
          .from("installation_contacts")
          .select("id, client_name, scheduled_at, periodo, anticipation_target_date, anticipation_status")
          .in("phone", phoneVariants)
          .eq("anticipation_status", "invited")
          .order("anticipation_invited_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (ant?.id) {
          const nowIso = new Date().toISOString();
          if (isAntSim) {
            await admin.from("installation_contacts").update({
              anticipation_status: "wants_anticipate",
              anticipation_responded_at: nowIso,
            }).eq("id", ant.id);

            // Notifica master/comercial
            try {
              await admin.from("crm_master_notifications").insert({
                kind: "antecipacao_solicitada",
                phone,
                client_name: ant.client_name,
                payload: {
                  installation_contact_id: ant.id,
                  scheduled_at: ant.scheduled_at,
                  periodo: ant.periodo,
                  target_date: ant.anticipation_target_date,
                  alert: `[AGENDA – ANTECIPAÇÃO] ${ant.client_name} quer antecipar para ${ant.anticipation_target_date}`,
                },
              });
            } catch (e) {
              console.warn("[webhook] insert master_notifications falhou:", e);
            }

            // Dispara template handoff_k2 para o cliente (substitui o texto livre).
            try {
              const creds = getCloudCredentials();
              if (creds) {
                const r = await sendHandoffByContact({
                  admin,
                  creds,
                  installationContactId: ant.id,
                  contexto: "a antecipação da sua instalação",
                });
                console.log("[webhook] handoff_k2 antecipacao_sim:", { ok: r.ok, status: r.status, error: r.error });
              } else {
                console.warn("[webhook] handoff_k2: cloud creds ausentes");
              }
            } catch (e) {
              console.warn("[webhook] handoff_k2 antecipacao_sim falhou:", e);
            }
          } else {
            // isAntNao
            const periodo = (ant.periodo || "a confirmar").toLowerCase();
            const dataAtual = (ant.scheduled_at || "").slice(0, 10).split("-").reverse().join("/");
            await admin.from("installation_contacts").update({
              anticipation_status: "declined",
              anticipation_responded_at: nowIso,
              confirmed_keep_original: true,
              status_contato: "confirmado",
              confirmed_at: nowIso,
            }).eq("id", ant.id);

            const replyText = `Combinado! Mantemos sua instalação para *${dataAtual}* no período da *${periodo}*. Até lá! 💙`;
            try {
              const WA_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
              const WA_PHONE_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
              if (WA_TOKEN && WA_PHONE_ID) {
                await fetch(`https://graph.facebook.com/v21.0/${WA_PHONE_ID}/messages`, {
                  method: "POST",
                  headers: { Authorization: `Bearer ${WA_TOKEN}`, "Content-Type": "application/json" },
                  body: JSON.stringify({ messaging_product: "whatsapp", to: phone, type: "text", text: { body: replyText } }),
                });
                await admin.from("whatsapp_messages").insert({
                  conversation_id: conversationId, role: "assistant", content: replyText,
                  metadata: { kind: "antecipacao_recusada" },
                });
              }
            } catch (e) {
              console.warn("[webhook] reply antecipacao_nao falhou:", e);
            }
          }

          return new Response(
            JSON.stringify({ ok: true, antecipacao: isAntSim ? "wants_anticipate" : "declined", conversation_id: conversationId }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
      }
    } catch (e) {
      console.warn("[webhook] antecipacao button handling falhou:", e);
    }

    // === Botões de confirmação de instalação ===
    // Detecta resposta de botão (Confirmar / Reagendar / Falar com atendente)
    // do template `confirmacao_instalacao_k2` e atualiza installation_contacts.
    try {
      const norm = text.trim().toLowerCase();
      const isConfirm = /^(confirmar|✅\s*confirmar|sim,?\s*confirmar|confirmo)/.test(norm);
      const isReagendar = /^(reagendar|🔄\s*reagendar|remarcar|quero\s*reagendar)/.test(norm);
      const isAtendente = /^(falar\s*com\s*atendente|📞\s*falar|atendente)/.test(norm);

      if (isConfirm || isReagendar || isAtendente) {
        // O telefone vem do WhatsApp com DDI (55...), mas em installation_contacts
        // pode estar gravado sem DDI. Tenta as duas variantes.
        const phoneVariants = Array.from(
          new Set([phone, phone.replace(/^55/, ""), `55${phone.replace(/^55/, "")}`]),
        );
        const { data: contact } = await admin
          .from("installation_contacts")
          .select("id, status_contato, scheduled_at")
          .in("phone", phoneVariants)
          .order("scheduled_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (contact?.id) {
          const patch: Record<string, any> = { updated_at: new Date().toISOString() };
          if (isConfirm) {
            patch.status_contato = "confirmado";
            patch.confirmed_at = new Date().toISOString();
          } else if (isReagendar) {
            patch.status_contato = "reagendar";
          } else if (isAtendente) {
            patch.status_contato = "handoff_humano";
          }
          await admin.from("installation_contacts").update(patch).eq("id", contact.id);
          console.log("[webhook] installation_contacts updated:", contact.id, patch.status_contato);

          // Reagendar e "Falar com atendente" também marcam handoff humano —
          // o time precisa entrar em contato pra remarcar/atender.
          if (isAtendente || isReagendar) {
            await admin
              .from("whatsapp_conversations")
              .update({ human_handoff: true, queue_key: "agenda" })
              .eq("id", conversationId);
            humanHandoff = true;
          } else {
            // Mesmo no "Confirmar" marcamos a conversa como pertencente à fila Agenda
            // para que o time tenha visibilidade do histórico daquele cliente.
            await admin
              .from("whatsapp_conversations")
              .update({ queue_key: "agenda" })
              .eq("id", conversationId);
          }

          // Envia confirmação automática (texto livre — janela 24h aberta pela resposta do cliente)
          const replyText = isConfirm
            ? "Show! Tá tudo certinho então 💙 Nosso técnico vai chegar no horário combinado. Qualquer coisa, é só chamar por aqui!"
            : isReagendar
            ? "Entendi! 🗓️ Vou passar agora pro nosso time de agendamento entrar em contato com você pra encontrar a melhor data. Em instantes alguém te chama por aqui, tá bom? 🙏"
            : "Beleza! Já vou chamar um atendente pra te ajudar por aqui. 💬";

          try {
            const WA_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
            const WA_PHONE_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
            if (WA_TOKEN && WA_PHONE_ID) {
              const r = await fetch(`https://graph.facebook.com/v21.0/${WA_PHONE_ID}/messages`, {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${WA_TOKEN}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  messaging_product: "whatsapp",
                  to: phone,
                  type: "text",
                  text: { body: replyText },
                }),
              });
              const respBody = await r.text().catch(() => "");
              console.log("[webhook] confirm reply sent:", r.status, respBody.slice(0, 200));

              await admin.from("whatsapp_messages").insert({
                conversation_id: conversationId,
                role: "assistant",
                content: replyText,
                metadata: { kind: "installation_button_reply", status: patch.status_contato },
              });
            }
          } catch (e) {
            console.warn("[webhook] failed to send confirm reply:", e);
          }

          // Não dispara IA — interação encerrada por botão
          return new Response(
            JSON.stringify({ ok: true, installation_button: patch.status_contato, conversation_id: conversationId }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }
      }
    } catch (e) {
      console.warn("[webhook] installation button handling failed:", e);
    }

    // === Suprime resposta automática da IA para clientes em fluxo de instalação ===
    // Se enviamos um template de confirmação/agendamento nos últimos 7 dias e o
    // contato ainda não foi confirmado, NÃO deixamos a Elis (winback) responder —
    // a interação cabe ao time de instalação (via botões do template ou contato direto).
    try {
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const phoneVariantsForInstall = Array.from(
        new Set([phone, phone.replace(/^55/, ""), `55${phone.replace(/^55/, "")}`]),
      );
      const { data: pendingInstall } = await admin
        .from("installation_contacts")
        .select("id, status_contato, whatsapp_sent_at")
        .in("phone", phoneVariantsForInstall)
        .not("whatsapp_sent_at", "is", null)
        .gte("whatsapp_sent_at", sevenDaysAgo)
        .in("status_contato", [
          "aguardando",
          "nao_contatado",
          "reagendar",
          "confirmado",
          "handoff_humano",
          "tecnico_a_caminho",
        ])
        .order("whatsapp_sent_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (pendingInstall?.id) {
        // Detecta acks simples ("ok", "obg", "valeu", emoji) — não acionam handoff
        // nem geram resposta da IA. Apenas suprimem o fluxo da Elis.
        const ackText = (text || "").trim().toLowerCase().replace(/[!.…]+$/g, "");
        const isSimpleAck =
          ackText.length <= 25 &&
          /^(ok|okay|okey|blz|beleza|ciente|certo|combinado|perfeito|show|tranquilo|tranquilow|valeu|vlw|obrigad[oa]|obg|grat[oa]|tá|ta|tá bom|ta bom|tudo bem|👍+|🙏+|✅+|💙+|❤️+|👌+|😊+)$/u.test(ackText);

        // Detecta perguntas comerciais (upgrade de plano, novos canais, valores,
        // contratação) que NÃO devem ir pra fila de agendamento — devem ser
        // redirecionadas pro canal oficial comercial 0800 591 2660.
        const commercialText = (text || "").toLowerCase();
        const isCommercialIntent =
          !isSimpleAck &&
          /(canais?|canal|combo|hbo|premiere|telecine|globoplay|paramount|disney|max\b|netflix|streaming|adicionar|colocar|incluir|upgrade|mudar (de )?plano|trocar (de )?plano|aumentar (a )?velocidade|fazer (um )?upgrade|quanto custa|qual (o )?valor|qual (o )?preço|plano de \d|mega|giga)/i.test(commercialText);

        console.log(
          "[webhook] inbound during installation flow — suppressing AI:",
          pendingInstall.id,
          "status=", pendingInstall.status_contato,
          "ack=", isSimpleAck,
          "commercial=", isCommercialIntent,
        );

        if (isCommercialIntent) {
          // Responde redirecionando para o canal comercial oficial e NÃO joga
          // a conversa na fila Agenda (não é demanda do time de instalação).
          const redirectText =
            "Oi! 💙 Aqui esse canal é só pra acompanhar sua instalação, então não consigo te passar valores ou mexer no seu plano por aqui 🙏. Pra falar de canais, planos e upgrades, chama nosso comercial direto no WhatsApp: https://wa.me/5508005912660 — eles te atendem rapidinho!";
          try {
            const WA_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
            const WA_PHONE_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
            if (WA_TOKEN && WA_PHONE_ID) {
              const r = await fetch(`https://graph.facebook.com/v21.0/${WA_PHONE_ID}/messages`, {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${WA_TOKEN}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  messaging_product: "whatsapp",
                  to: phone,
                  type: "text",
                  text: { body: redirectText, preview_url: false },
                }),
              });
              const respBody = await r.text().catch(() => "");
              console.log("[webhook] commercial redirect sent:", r.status, respBody.slice(0, 200));
              await admin.from("whatsapp_messages").insert({
                conversation_id: conversationId,
                role: "assistant",
                content: redirectText,
                metadata: { kind: "commercial_redirect_during_installation", installation_contact_id: pendingInstall.id },
              });
              try {
                await admin.from("bot_support_redirect_log").insert({
                  conversation_id: conversationId,
                  phone,
                  client_message: text || null,
                  bot_reply: redirectText,
                  trigger: "commercial_during_installation",
                });
              } catch (_) { /* tabela opcional */ }
            }
          } catch (e) {
            console.warn("[webhook] commercial redirect send failed:", e);
          }
          return new Response(
            JSON.stringify({
              ok: true,
              ai_suppressed: "pending_installation",
              commercial_redirect: true,
              installation_contact_id: pendingInstall.id,
              conversation_id: conversationId,
            }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
          );
        }

        if (!isSimpleAck) {
          await admin
            .from("whatsapp_conversations")
            .update({ human_handoff: true, status: "open", queue_key: "agenda", last_message_at: new Date().toISOString() })
            .eq("id", conversationId);

          // Dispara notificação para os responsáveis (template handoff_humano_atendimento)
          try {
            await fetch(`${SUPABASE_URL}/functions/v1/notify-installation-handoff`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${SERVICE_ROLE}`,
              },
              body: JSON.stringify({
                installation_contact_id: pendingInstall.id,
                conversation_id: conversationId,
              }),
            });
          } catch (e) {
            console.warn("[webhook] notify-installation-handoff dispatch failed:", e);
          }
        }

        return new Response(
          JSON.stringify({
            ok: true,
            ai_suppressed: "pending_installation",
            simple_ack: isSimpleAck,
            installation_contact_id: pendingInstall.id,
            conversation_id: conversationId,
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
    } catch (e) {
      console.warn("[webhook] pending-installation suppression check failed:", e);
    }

    if (humanHandoff) {
      const { data: latestAssistant } = await admin
        .from("whatsapp_messages")
        .select("id, metadata, content")
        .eq("conversation_id", conversationId)
        .eq("role", "assistant")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const handoffMetadata = latestAssistant?.metadata as { handoff?: boolean; evolution_ok?: boolean } | null;
      const staleAutoHandoff = handoffMetadata?.handoff === true && handoffMetadata?.evolution_ok !== true;

      if (staleAutoHandoff) {
        console.warn("clearing stale handoff after failed transfer message", conversationId);
        humanHandoff = false;
        await admin
          .from("whatsapp_conversations")
          .update({ human_handoff: false, status: "open", last_message_at: new Date().toISOString() })
          .eq("id", conversationId);
      }
    }

    // === K2Cob: espelha inbound na fila humana e suprime a IA quando operador assumiu ===
    // Se existe uma conversa K2Cob aberta (não encerrada) para esse telefone, espelha
    // a mensagem do cliente em k2cob_messages para o operador/supervisor verem em
    // tempo real. Se o operador já assumiu (assigned_to != null e status != 'aguardando'),
    // a IA (Cecília/respond) NÃO deve responder por cima — quem conduz é o humano.
    let k2cobSuppressAI = false;
    // Isabela (K2Cob) precisa poder responder mesmo quando a whatsapp_conversations
    // legada está com human_handoff=true (herança de atendimentos antigos do CRM).
    // Se existir conversa K2Cob aberta, sem operador e em 'aguardando'/'aguardando_pagamento',
    // liberamos a IA — a persona vai ser resolvida no whatsapp-ai-respond (ISABELA_K2COB).
    let k2cobForceAI = false;
    try {
      if (atlasPilotLead?.id) {
        console.log("[atlas-pilot] skipping K2Cob mirror/suppression for Atlas conversation", {
          conversation_id: conversationId,
          campaign_lead_id: atlasPilotLead.id,
        });
      } else {
      const { data: kconv } = await admin
        .from("k2cob_conversations")
        .select("id, status, assigned_to, unread_count, payment_confirmed_at")
        .eq("phone", phone)
        .order("last_message_at", { ascending: false, nullsFirst: false })
        .limit(1)
        .maybeSingle();

      if (kconv?.id) {
        // Reaproveita a mídia já baixada no insert de whatsapp_messages acima
        // (evita baixar duas vezes do Graph). Se a captura principal falhou,
        // tenta novamente aqui (fallback) para não deixar o operador K2Cob no escuro.
        let mediaUrl: string | null = inboundMediaUrl;
        let mediaType: string | null = inboundMediaType;
        if (!mediaUrl) {
          try {
            const raw = (messageMetadata as any)?.raw;
            const msgType = (messageMetadata as any)?.message_type as string | undefined;
            const creds = getCloudCredentials();
            const mediaNode =
              raw?.image || raw?.document || raw?.audio || raw?.video ||
              raw?.voice || raw?.sticker || null;
            if (creds && raw && mediaNode?.id) {
              const kind =
                raw.image ? "image" :
                raw.sticker ? "image" :
                raw.audio || raw.voice ? "audio" :
                raw.video ? "video" :
                "document";
              const metaRes = await fetch(
                `https://graph.facebook.com/v21.0/${mediaNode.id}`,
                { headers: { Authorization: `Bearer ${creds.token}` } },
              );
              const metaJson = await metaRes.json().catch(() => ({} as any));
              const downloadUrl = metaJson?.url as string | undefined;
              const mime = (metaJson?.mime_type || mediaNode?.mime_type || "application/octet-stream") as string;
              if (downloadUrl) {
                const fileRes = await fetch(downloadUrl, {
                  headers: { Authorization: `Bearer ${creds.token}` },
                });
                if (fileRes.ok) {
                  const buf = new Uint8Array(await fileRes.arrayBuffer());
                  const ext =
                    (mime.split("/")[1] || "bin").split(";")[0].replace(/[^a-z0-9]/gi, "") || "bin";
                  const path = `inbound/${kconv.id}/${mediaNode.id}.${ext}`;
                  const { error: upErr } = await admin.storage
                    .from("k2cob-attachments")
                    .upload(path, buf, { contentType: mime, upsert: true });
                  if (!upErr) {
                    const { data: signed } = await admin.storage
                      .from("k2cob-attachments")
                      .createSignedUrl(path, 60 * 60 * 24 * 365);
                    if (signed?.signedUrl) {
                      mediaUrl = signed.signedUrl;
                      mediaType = kind;
                    }
                  } else {
                    console.warn("[webhook] k2cob media upload failed:", upErr.message);
                  }
                } else {
                  console.warn("[webhook] k2cob media download failed", fileRes.status);
                }
              }
            } else if (msgType && msgType !== "text" && msgType !== "button" && msgType !== "interactive") {
              mediaType = msgType;
            }
          } catch (mErr) {
            console.warn("[webhook] k2cob media capture error:", (mErr as any)?.message);
          }
        }


        // Evita duplicar quando o bloco "Quero receber o PIX" já gravou a
        // mensagem inbound do clique na ordem correta (antes dos outbounds).
        if (!k2cobPixInboundMirrored) {
          await admin.from("k2cob_messages").insert({
            conversation_id: kconv.id,
            direction: "inbound",
            body: text,
            media_url: mediaUrl,
            media_type: mediaType,
            wa_message_id: (messageMetadata as any)?.message_id ?? null,
            wa_status: "delivered",
          });
        }
        const patch: Record<string, unknown> = {
          last_message_at: new Date().toISOString(),
          last_inbound_at: new Date().toISOString(),
          unread_count: (Number((kconv as any).unread_count) || 0) + 1,
        };
        // Preserva "aguardando_pagamento": cliente enviou comprovante ou
        // qualquer mensagem após receber o PIX da Isabela. NÃO joga na fila
        // dos agentes — o watcher (k2cob-check-contract-paid) detecta a
        // baixa no IXC e encerra automaticamente. Só derivamos ao humano
        // se a IA explicitamente escalar (fluxo separado).
        const isAwaitingPayment = kconv.status === "aguardando_pagamento" && !(kconv as any).payment_confirmed_at;
        if (!isAwaitingPayment && (kconv.status === "encerrada" || (!kconv.assigned_to && kconv.status !== "aguardando"))) {
          patch.status = "aguardando";
          patch.assigned_to = null;
          patch.assigned_at = null;
          patch.closed_at = null;
        }
        await admin
          .from("k2cob_conversations")
          .update(patch)
          .eq("id", kconv.id);

        if (kconv.assigned_to && kconv.status !== "aguardando") {
          k2cobSuppressAI = true;
        } else if (!kconv.assigned_to && (kconv.status === "aguardando" || kconv.status === "aguardando_pagamento" || patch.status === "aguardando")) {
          // Sem operador humano assumindo — Isabela pode/deve responder,
          // mesmo que a whatsapp_conversations do CRM esteja com human_handoff=true legado.
          k2cobForceAI = true;
        }

        // Cópia aos masters: cliente respondeu mas não há atendente K2Cob online
        try {
          const cutoff = new Date(Date.now() - 90_000).toISOString();
          const { count: onlineCount } = await admin
            .from("k2cob_agent_presence")
            .select("user_id", { count: "exact", head: true })
            .eq("status", "online")
            .gte("last_heartbeat", cutoff);
          const isAguardando = !kconv.assigned_to || patch.status === "aguardando";
          if (isAguardando && (onlineCount ?? 0) === 0) {
            fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/notify-master`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
              },
              body: JSON.stringify({
                kind: "k2cob_client_response",
                message:
                  `💬 *K2Cob — cliente respondeu fora do horário*\n\n` +
                  `Cliente: ${(kconv as any).client_name || phone}\n` +
                  `Tel: ${phone}\n\n` +
                  `Mensagem: ${(text || "").slice(0, 280) || "(mídia)"}`,
                phone,
                client_name: (kconv as any).client_name ?? null,
                conversation_id: kconv.id,
              }),
            }).catch((e) => console.warn("notify-master k2cob_client_response failed:", e));
          }
        } catch (e) {
          console.warn("[webhook] k2cob client_response notify failed:", e);
        }
      }
      }
    } catch (e) {
      console.warn("[webhook] k2cob inbound mirror failed:", e);
    }

    // Se a conversa está em handoff humano (CRM) OU operador K2Cob já assumiu,
    // NÃO responde com IA — a não ser que exista fluxo K2Cob ativo pedindo a Isabela
    // (k2cobForceAI supera human_handoff legado da whatsapp_conversations).
    if ((humanHandoff || k2cobSuppressAI) && !k2cobForceAI) {
      return new Response(
        JSON.stringify({
          ok: true,
          handoff: humanHandoff,
          k2cob_handoff: k2cobSuppressAI,
          conversation_id: conversationId,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    // Dispara o respond em background (waitUntil mantém a execução viva após retornar a Response)
    const respondUrl = `${SUPABASE_URL}/functions/v1/whatsapp-ai-respond`;
    const dispatch = fetch(respondUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${SERVICE_ROLE}`,
      },
      body: JSON.stringify({ conversation_id: conversationId, phone }),
    })
      .then(async (r) => {
        const body = await r.text().catch(() => "");
        console.log("respond dispatch status:", r.status, body.slice(0, 300));
      })
      .catch((e) => console.error("respond dispatch error:", e));

    // @ts-ignore - EdgeRuntime é global no Deno Deploy do Supabase
    if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(dispatch);
    else await dispatch;

    return new Response(
      JSON.stringify({ ok: true, conversation_id: conversationId }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("whatsapp-webhook error:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
