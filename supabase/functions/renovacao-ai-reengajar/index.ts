// renovacao-ai-reengajar
// Reengaja clientes do piloto renov_ia que clicaram em "Quero meu presente",
// receberam o pedido de CPF da Cecília e não retornaram.
//
// Estratégia: free-form (dentro da janela 24h), com nova abordagem —
// quebra de gelo, CPF mascarado e pedido dos 3 primeiros dígitos.
//
// POST { dry_run?: boolean, only_phones?: string[], max_hours?: number }
//   - max_hours: limite da janela (padrão 23, pra dar margem de segurança)
//   - only_phones: se passado, filtra apenas esses telefones
//   - dry_run: monta a mensagem mas não envia
//
// Resposta: { results: [{ phone, status, message?, error? }] }

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { getCloudCredentials, sendText } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const IXC_BASE_URL = "https://sistemak2.com.br/webservice/v1";
const SUPERVISOR_PHONE = Deno.env.get("RENOVACAO_AI_SUPERVISOR_PHONE") || "5511981969605";

async function ixcRequest(token: string, endpoint: string, payload: Record<string, unknown>) {
  const headers = {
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

function primeiroNome(nome: string | null): string {
  if (!nome) return "";
  const p = nome.trim().split(/\s+/)[0] || "";
  return p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
}

function mascaraDoc(cpf: string | null): { mask: string; tipo: "cpf" | "cnpj" | "desconhecido" } {
  const d = (cpf || "").replace(/\D/g, "");
  if (d.length === 11) return { mask: `***.${d.slice(3, 6)}.***-**`, tipo: "cpf" };
  if (d.length === 14) return { mask: `**.***.${d.slice(5, 8)}/****-**`, tipo: "cnpj" };
  return { mask: "", tipo: "desconhecido" };
}

function buildReengageMessage(nome: string, mask: string, docLabel: string): string {
  const saudacao = nome ? `Oi, ${nome}!` : "Oi!";
  return `${saudacao} Aqui é a Cecília da K2 Network 😊

Não quero que você perca o seu presente de upgrade de +100 Mega 🎁 — ele ainda está reservado pra você!

Eu entendo totalmente a preocupação em passar o ${docLabel} completo por aqui. Então vamos fazer diferente: eu já vou te mostrar os números do meio do seu ${docLabel} cadastrado, e você só me confirma os *3 primeiros dígitos*, combinado?

Seu ${docLabel} cadastrado: ${mask}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || Deno.env.get("IXC_API_TOKEN");
    if (!IXC_TOKEN) {
      return new Response(JSON.stringify({ error: "missing_ixc_token" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const creds = getCloudCredentials();
    const body = await req.json().catch(() => ({}));
    const dry_run: boolean = body.dry_run === true;
    const max_hours: number = Number(body.max_hours ?? 23);
    const only_phones: string[] | null = Array.isArray(body.only_phones) ? body.only_phones : null;
    const force_window: boolean = body.force_window === true;

    // Janela de educação: não disparar antes das 8h nem depois das 20h (SP).
    // Aceita override via body.force_window=true para execuções manuais.
    const nowSp = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }));
    const hourSp = nowSp.getHours();
    if (!force_window && (hourSp < 8 || hourSp >= 20)) {
      return new Response(JSON.stringify({
        ok: true, skipped: "outside_send_window", hour_sp: hourSp,
        note: "Reengajamento só dispara entre 08h e 20h (SP). Use force_window=true para manual.",
      }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Buscar candidatos: queue_key=renov_ia, último inbound dentro de max_hours, bot foi o último a falar
    const since = new Date(Date.now() - max_hours * 3600 * 1000).toISOString();
    const { data: convs } = await admin
      .from("whatsapp_conversations")
      .select("id, phone")
      .eq("queue_key", "renov_ia");

    if (!convs || convs.length === 0) {
      return new Response(JSON.stringify({ ok: true, results: [], note: "sem_conversas_renov_ia" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const results: any[] = [];

    for (const conv of convs) {
      if (only_phones && !only_phones.includes(conv.phone)) continue;

      // verifica última inbound/outbound
      const { data: msgs } = await admin
        .from("whatsapp_messages")
        .select("role, created_at")
        .eq("conversation_id", conv.id)
        .order("created_at", { ascending: false })
        .limit(20);
      const lastIn = (msgs || []).find((m: any) => m.role === "user");
      const lastOut = (msgs || []).find((m: any) => m.role === "assistant");
      if (!lastIn) { continue; }
      if (lastIn.created_at < since) { continue; }
      if (lastOut && lastOut.created_at < lastIn.created_at) { continue; } // cliente foi o último, não precisa reengajar

      // Pega outreach + contrato + ixc_cliente_id
      const variants = Array.from(new Set([conv.phone, conv.phone.replace(/^55/, ""), `55${conv.phone.replace(/^55/, "")}`]));
      const { data: outreach } = await admin
        .from("renovacao_outreach")
        .select("renovacao_id, contratos_renovacao(id, ixc_cliente_id, ixc_contrato_id, cliente_nome, status_negociacao, data_renovacao_ixc, data_renovacao_efetiva)")
        .in("phone", variants)
        .order("sent_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      const contrato: any = (outreach as any)?.contratos_renovacao ?? {};

      // GUARD: se o contrato já foi renovado (status ou data_renovacao_ixc atualizada),
      // NUNCA reengajar — evita mensagem de "retomar o papo" para quem já assinou.
      const RENOVADO_STATUSES = new Set(["renovado", "renovado_ia", "encerrado", "cancelado", "perdido"]);
      const statusNeg = String(contrato.status_negociacao ?? "").toLowerCase();
      const todayStr = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" }))
        .toISOString().slice(0, 10);
      const renovouNoIxc = contrato.data_renovacao_ixc && String(contrato.data_renovacao_ixc) >= todayStr;
      if (RENOVADO_STATUSES.has(statusNeg) || renovouNoIxc) {
        // encerra a conversa no bot pra não reprocessar
        await admin.from("whatsapp_conversations")
          .update({ queue_key: "renov_ia_encerrado" })
          .eq("id", conv.id);
        results.push({
          phone: conv.phone,
          status: "skip_ja_renovado",
          status_negociacao: statusNeg || null,
          data_renovacao_ixc: contrato.data_renovacao_ixc || null,
        });
        continue;
      }

      // Confirmação em tempo real no IXC: mesmo contrato pode ter renovado
      // depois da última sync. Rechecar antes de disparar free-form.
      if (contrato.ixc_contrato_id) {
        try {
          const jc = await ixcRequest(IXC_TOKEN, "cliente_contrato", {
            qtype: "cliente_contrato.id", query: String(contrato.ixc_contrato_id), oper: "=",
            page: "1", rp: "1", sortname: "cliente_contrato.id", sortorder: "asc",
          });
          const rc = Array.isArray(jc?.registros) ? jc.registros[0] : null;
          const dataRenovIxc = String(rc?.data_renovacao ?? "").slice(0, 10);
          if (dataRenovIxc && !dataRenovIxc.startsWith("0000") && dataRenovIxc >= todayStr) {
            await admin.from("contratos_renovacao")
              .update({ status_negociacao: "renovado", data_renovacao_ixc: dataRenovIxc })
              .eq("ixc_contrato_id", String(contrato.ixc_contrato_id));
            await admin.from("whatsapp_conversations")
              .update({ queue_key: "renov_ia_encerrado" })
              .eq("id", conv.id);
            results.push({ phone: conv.phone, status: "skip_renovado_ixc_live", data_renovacao_ixc: dataRenovIxc });
            continue;
          }
        } catch (e) {
          // se o IXC falhar na recheck, seguimos com o guard local acima; não bloqueia
          console.warn("[reengajar] recheck ixc falhou", (e as any)?.message);
        }
      }

      let cpf: string | null = null;
      let nomeIxc: string | null = null;
      if (contrato.ixc_cliente_id) {
        try {
          const j = await ixcRequest(IXC_TOKEN, "cliente", {
            qtype: "cliente.id", query: String(contrato.ixc_cliente_id), oper: "=",
            page: "1", rp: "1", sortname: "cliente.id", sortorder: "asc",
          });
          const r = Array.isArray(j?.registros) ? j.registros[0] : null;
          if (r) { cpf = String(r.cnpj_cpf || ""); nomeIxc = String(r.razao || ""); }
        } catch (e) {
          results.push({ phone: conv.phone, status: "ixc_error", error: (e as any)?.message ?? String(e) });
          continue;
        }
      }

      const mascara = mascaraDoc(cpf);
      if (!mascara.mask) {
        results.push({ phone: conv.phone, status: "skip_sem_doc" });
        continue;
      }
      const nome = primeiroNome(contrato.cliente_nome ?? nomeIxc);
      const docLabel = mascara.tipo === "cnpj" ? "CNPJ" : "CPF";
      const message = buildReengageMessage(nome, mascara.mask, docLabel);

      if (dry_run) {
        results.push({ phone: conv.phone, status: "dry_run", message });
        continue;
      }

      try {
        let sentId: string | null = null;
        if (creds) {
          const r = await sendText({ creds, phone: conv.phone, text: message });
          if (r.ok) sentId = r.messageId ?? null;
          else { results.push({ phone: conv.phone, status: "send_error", error: r.error || "send_failed" }); continue; }
        }
        await admin.from("whatsapp_messages").insert({
          conversation_id: conv.id,
          role: "assistant",
          content: message,
          wa_message_id: sentId,
          metadata: { kind: "renovacao_ai_reengajamento", persona: "cecilia" },
        });
        // relay supervisor (resumido)
        if (creds) {
          await sendText({ creds, phone: SUPERVISOR_PHONE,
            text: `[Renov_IA · ${nome || conv.phone}] 🔄 Reengajamento enviado (CPF mascarado).` })
            .catch(() => {});
        }
        results.push({ phone: conv.phone, status: "sent", message_id: sentId });
      } catch (e: any) {
        results.push({ phone: conv.phone, status: "error", error: e?.message ?? String(e) });
      }
    }

    return new Response(JSON.stringify({ ok: true, total: results.length, results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    console.error("[renovacao-ai-reengajar]", e?.stack || e?.message || String(e));
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
