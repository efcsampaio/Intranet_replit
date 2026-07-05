// renovacao-ai-followup-contrato
// Reaproveita conversas do piloto renov_ia para reenviar o convite de
// renovação em DUAS mensagens (texto explicativo + link isolado e clicável).
//
// Funciona via free-form (janela de 24h). Clientes fora da janela retornam
// status "fora_janela" e precisam de template HSM.
//
// POST { dry_run?, only_phones?: string[], max_hours?: number }

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";
import { botDispatchGuard } from "../_shared/business-hours.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPERVISOR_PHONE = Deno.env.get("RENOVACAO_AI_SUPERVISOR_PHONE") || "5511981969605";
const LINK = "https://sistemak2.com.br/central_assinante_web/login";

function firstName(nome: string | null): string {
  if (!nome) return "";
  const p = nome.trim().split(/\s+/)[0] || "";
  return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
}

function buildIntro(nome: string): string {
  const ola = nome ? `Olá, ${nome}!` : "Olá!";
  return `${ola} 💙

Para liberar o seu *presente de +100 Mega* 🎁 é necessário fazer a renovação do contrato — e pode ficar tranquilo(a): *não tem nenhum custo adicional*, sua mensalidade segue exatamente igual.

Pra facilitar o seu acesso, vou te enviar o link da central na próxima mensagem, ok? 👇`;
}

function buildLinkBlock(): string {
  return `${LINK}

🔑 *Login:* seu e-mail cadastrado
🔑 *Senha:* CPF/CNPJ do titular (só os números)

📍 *Como chegar na renovação depois do login:*
1️⃣ No menu lateral, toque em *Meus Contratos*
2️⃣ Abra o contrato ativo
3️⃣ Toque em *Renovar / Assinar Contrato* e confirme

Me avisa por aqui assim que tiver assinado, combinado? 😊
(Se não aparecer a opção, é só me avisar que eu chamo um especialista pra liberar.)`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const creds = getCloudCredentials();
    const body = await req.json().catch(() => ({}));
    const dry_run: boolean = body.dry_run === true;
    const max_hours: number = Number(body.max_hours ?? 23);
    const only_phones: string[] | null = Array.isArray(body.only_phones) ? body.only_phones : null;

    if (!dry_run) {
      const _botGuard = botDispatchGuard(body, corsHeaders);
      if (_botGuard) return _botGuard;
    }


    const { data: convs } = await admin
      .from("whatsapp_conversations")
      .select("id, phone")
      .eq("queue_key", "renov_ia");

    if (!convs?.length) {
      return new Response(JSON.stringify({ ok: true, results: [] }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const cutoff = Date.now() - max_hours * 3600 * 1000;
    const results: any[] = [];

    for (const conv of convs) {
      if (only_phones && !only_phones.includes(conv.phone)) continue;

      const { data: msgs } = await admin
        .from("whatsapp_messages")
        .select("role, created_at, content, metadata")
        .eq("conversation_id", conv.id)
        .order("created_at", { ascending: false })
        .limit(30);
      const lastIn = (msgs || []).find((m: any) => m.role === "user");
      if (!lastIn || new Date(lastIn.created_at).getTime() < cutoff) {
        results.push({ phone: conv.phone, status: "fora_janela" });
        continue;
      }
      // evita duplicar followup recente
      const jaFez = (msgs || []).some((m: any) =>
        m.role === "assistant" && m?.metadata?.kind === "renovacao_ai_followup_contrato"
      );
      if (jaFez) {
        results.push({ phone: conv.phone, status: "ja_enviado" });
        continue;
      }

      // nome via outreach/contrato
      const variants = Array.from(new Set([conv.phone, conv.phone.replace(/^55/, ""), `55${conv.phone.replace(/^55/, "")}`]));
      const { data: outreach } = await admin
        .from("renovacao_outreach")
        .select("contratos_renovacao(cliente_nome)")
        .in("phone", variants)
        .order("sent_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const nome = firstName((outreach as any)?.contratos_renovacao?.cliente_nome ?? "");

      const intro = buildIntro(nome);
      const linkBlock = buildLinkBlock();

      if (dry_run) {
        results.push({ phone: conv.phone, status: "dry_run", intro, linkBlock });
        continue;
      }
      if (!creds) {
        results.push({ phone: conv.phone, status: "no_creds" });
        continue;
      }

      const r1 = await sendText({ creds, phone: conv.phone, text: intro });
      if (!r1.ok) {
        results.push({ phone: conv.phone, status: "send_error", step: "intro", error: r1.error });
        continue;
      }
      await admin.from("whatsapp_messages").insert({
        conversation_id: conv.id, role: "assistant", content: intro,
        wa_message_id: r1.messageId ?? null,
        metadata: { kind: "renovacao_ai_followup_contrato", part: "intro", persona: "cecilia" },
      });

      // pequena pausa para garantir ordem de entrega
      await new Promise((r) => setTimeout(r, 800));

      const r2 = await sendText({ creds, phone: conv.phone, text: linkBlock, previewUrl: true });
      if (!r2.ok) {
        results.push({ phone: conv.phone, status: "send_error", step: "link", error: r2.error });
        continue;
      }
      await admin.from("whatsapp_messages").insert({
        conversation_id: conv.id, role: "assistant", content: linkBlock,
        wa_message_id: r2.messageId ?? null,
        metadata: { kind: "renovacao_ai_followup_contrato", part: "link", persona: "cecilia" },
      });

      if (creds) {
        await sendText({ creds, phone: SUPERVISOR_PHONE,
          text: `[Renov_IA · ${nome || conv.phone}] 🔁 Follow-up contrato enviado (intro + link).` }).catch(() => {});
      }
      results.push({ phone: conv.phone, status: "sent" });
    }

    return new Response(JSON.stringify({ ok: true, total: results.length, results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    console.error("[renovacao-ai-followup-contrato]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
