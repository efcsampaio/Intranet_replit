// renovacao-corrigir-planos-hoje
// Correção emergencial (bug 08/07/2026): contratos 400 MEGAS / 400 MEGAS PLUS
// preparados hoje foram enviados ao IXC com id_vd_contrato = 98 (300 MEGAS),
// rebaixando 100MB em vez de subir 100MB.
//
// Fluxo:
//   1) Identifica contratos em contratos_renovacao onde raw_ixc.prepare_contract
//      foi aplicado hoje (America/Sao_Paulo) E o id_vd_contrato aplicado NÃO
//      é o alvo correto conforme resolvePlanoAlvo(plano_nome, id_filial).
//   2) Para cada um:
//        - consulta IXC para saber o plano ATUAL (operadores podem ter
//          corrigido manualmente já — respeitar).
//        - se ainda errado, chama renovacao-ixc-prepare-contract com plano
//          correto (que faz PUT no IXC e mantém status AA).
//        - envia mensagem de esclarecimento via WhatsApp (template livre,
//          janela 24h já aberta pois cliente foi contatado hoje).
//   3) Grava log em raw_ixc.correcao_planos.
//
// Body:
//   { dry_run?: boolean = true, apenas_ixc_check?: boolean = false, limit?: number = 500 }
//
// dry_run=true (default): apenas devolve a lista do que faria.
// apenas_ixc_check=true: só consulta o IXC e devolve status atual, sem PUT nem msg.
//
// Requer SERVICE_ROLE; roda com verify_jwt=false por default do projeto.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { resolvePlanoAlvo } from "../_shared/renovacao-plano-map.ts";
import { getCloudCredentials, sendTemplate, sanitizePhone } from "../_shared/whatsapp-cloud.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const IXC_BASE = "https://sistemak2.com.br/webservice/v1";

async function ixcListar(token: string, endpoint: string, payload: Record<string, unknown>) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(payload)) params.append(k, String(v));
  const r = await fetch(`${IXC_BASE}/${endpoint}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Authorization": `Basic ${btoa(token)}`,
      "ixcsoft": "listar",
    },
    body: params.toString(),
  });
  const t = await r.text();
  try { return JSON.parse(t); } catch { return null; }
}

// Datas DD/MM/YYYY para PUT do IXC (mesma lógica do prepare-contract).
function convertDates(rec: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const re = /^(\d{4})-(\d{2})-(\d{2})$/;
  for (const [k, v] of Object.entries(rec)) {
    if (typeof v === "string") {
      if (v === "0000-00-00") { out[k] = ""; continue; }
      const m = v.match(re);
      if (m) { out[k] = `${m[3]}/${m[2]}/${m[1]}`; continue; }
    }
    out[k] = v;
  }
  return out;
}

async function ixcPutPlano(token: string, contratoId: string, novoPlanoId: string, currentRecord: Record<string, unknown>) {
  const merged = { ...currentRecord, id_vd_contrato: novoPlanoId };
  const r = await fetch(`${IXC_BASE}/cliente_contrato/${contratoId}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Basic ${btoa(token)}`,
    },
    body: JSON.stringify(convertDates(merged)),
  });
  const text = await r.text();
  let parsed: any = null; try { parsed = JSON.parse(text); } catch {}
  const ok = r.status >= 200 && r.status < 300 && (!parsed || parsed?.type !== "error");
  return { ok, status: r.status, body: parsed ?? text };
}

async function sendFreeText(creds: any, phone: string, text: string) {
  // Envio de texto livre via Meta Cloud (janela 24h já aberta hoje).
  const url = `https://graph.facebook.com/v21.0/${creds.phoneNumberId}/messages`;
  const r = await fetch(url, {
    method: "POST",
    headers: { "Authorization": `Bearer ${creds.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: sanitizePhone(phone),
      type: "text",
      text: { body: text },
    }),
  });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok && !j?.error, status: r.status, body: j };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || Deno.env.get("IXC_API_TOKEN");
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    if (!IXC_TOKEN) return new Response(JSON.stringify({ error: "missing_ixc_token" }), { status: 500, headers: corsHeaders });

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const body = await req.json().catch(() => ({}));
    const dryRun: boolean = body.dry_run !== false; // default TRUE (seguro)
    const apenasCheck: boolean = body.apenas_ixc_check === true;
    const limit = Math.max(1, Math.min(2000, Number(body.limit ?? 500)));

    // 1) Candidatos: preparados desde 00:00 UTC hoje (cobre o dia SP com folga).
    const cutoff = new Date();
    cutoff.setUTCHours(0, 0, 0, 0);

    const { data: rows, error } = await admin
      .from("contratos_renovacao")
      .select("id, ixc_contrato_id, ixc_cliente_id, id_filial, cliente_nome, cliente_telefone, plano_nome, raw_ixc")
      .not("raw_ixc->prepare_contract", "is", null)
      .gte("updated_at", cutoff.toISOString())
      .order("updated_at", { ascending: false })
      .limit(limit);
    if (error) throw error;

    const candidatos = (rows ?? []).filter((r: any) => {
      const applied = r?.raw_ixc?.prepare_contract?.applied_at;
      if (!applied) return false;
      return new Date(applied).getTime() >= cutoff.getTime();
    });

    const creds = !dryRun && !apenasCheck ? getCloudCredentials() : null;
    if (!dryRun && !apenasCheck && !creds) {
      return new Response(JSON.stringify({ error: "whatsapp_credentials_missing" }), { status: 500, headers: corsHeaders });
    }

    const resultados: any[] = [];

    async function processar(r: any) {
      const alvo = resolvePlanoAlvo(r.plano_nome, r.id_filial);
      const aplicado = String(r.raw_ixc?.prepare_contract?.changes?.id_vd_contrato ?? "");
      const linha: any = {
        ixc_contrato_id: r.ixc_contrato_id,
        cliente_nome: r.cliente_nome,
        telefone: r.cliente_telefone,
        plano_nome: r.plano_nome,
        id_filial: r.id_filial,
        aplicado_id_vd: aplicado,
        alvo_id_vd: alvo?.plano_novo_id ?? null,
        alvo_motivo: alvo?.motivo ?? "sem_mapeamento",
        precisa_corrigir: !!alvo && alvo.plano_novo_id !== aplicado,
      };
      if (!linha.precisa_corrigir) return linha;

      // Se PUT já foi feito com sucesso em rodada anterior, pula IXC e vai só
      // enviar a msg de esclarecimento (importante para re-run após falha msg).
      const jaCorrigidoNoDB = r.raw_ixc?.correcao_planos?.prep_ok === true;
      let atual: any = null;

      if (!jaCorrigidoNoDB) {
        const j = await ixcListar(IXC_TOKEN!, "cliente_contrato", {
          qtype: "cliente_contrato.id", query: r.ixc_contrato_id, oper: "=", page: "1", rp: "1",
        });
        atual = Array.isArray(j?.registros) ? j.registros[0] : null;
        linha.ixc_id_vd_atual = String(atual?.id_vd_contrato ?? "");
        linha.ixc_ja_correto = alvo && linha.ixc_id_vd_atual === alvo.plano_novo_id;

        if (linha.ixc_ja_correto) { linha.acao = "skip_ja_correto"; return linha; }
        if (apenasCheck)         { linha.acao = "check_only"; return linha; }
        if (dryRun)              { linha.acao = "would_fix"; return linha; }

        try {
          const put = await ixcPutPlano(IXC_TOKEN!, r.ixc_contrato_id, alvo!.plano_novo_id, atual!);
          linha.prep_ok = put.ok;
          linha.prep_status = put.status;
          if (!put.ok) linha.prep_body = put.body;
        } catch (e: any) {
          linha.prep_ok = false;
          linha.prep_error = e?.message ?? String(e);
        }
      } else {
        linha.prep_ok = true;
        linha.acao = "msg_only_retry";
        if (dryRun) return linha;
      }

      if (linha.prep_ok && r.cliente_telefone) {
        const firstName = String(r.cliente_nome ?? "").trim().split(/\s+/)[0] || "tudo bem";
        const txt =
          `Olá ${firstName}! 👋\n\n` +
          `Aqui é a Cecília da K2 Network. Identificamos uma falha sistêmica na campanha de renovação de hoje que ajustou temporariamente o plano do seu contrato para uma velocidade menor. 🙏\n\n` +
          `Já corrigimos: seu plano está atualizado corretamente para *${alvo!.velocidade_nova_mb} MEGAS* (upgrade de +100 Mega como presente de renovação, sem custo adicional). 🚀\n\n` +
          `Pedimos desculpas pelo transtorno! Qualquer dúvida, é só responder aqui. 💙`;
        const s = await sendFreeText(creds, r.cliente_telefone, txt);
        linha.msg_ok = s.ok;
        linha.msg_status = s.status;
      }

      try {
        const stamp = new Date().toISOString();
        const rawNext = {
          ...(r.raw_ixc as any),
          correcao_planos: {
            aplicado_antes: aplicado,
            aplicado_depois: alvo!.plano_novo_id,
            motivo: alvo!.motivo,
            prep_ok: !!linha.prep_ok,
            msg_ok: !!linha.msg_ok,
            applied_at: stamp,
          },
        };
        await admin.from("contratos_renovacao").update({ raw_ixc: rawNext, updated_at: stamp }).eq("id", r.id);
      } catch (e) {
        console.warn("[corrigir-planos] log fail:", (e as any)?.message);
      }
      return linha;
    }

    // Processa em paralelo por chunks de 8 (evita saturar IXC).
    const CHUNK = 8;
    for (let i = 0; i < candidatos.length; i += CHUNK) {
      const batch = candidatos.slice(i, i + CHUNK);
      const out = await Promise.all(batch.map(processar));
      resultados.push(...out);
    }

    const summary = {
      total_candidatos: candidatos.length,
      precisam_corrigir: resultados.filter((x) => x.precisa_corrigir).length,
      ja_corretos_no_ixc: resultados.filter((x) => x.ixc_ja_correto).length,
      corrigidos_agora: resultados.filter((x) => x.prep_ok === true).length,
      msgs_enviadas: resultados.filter((x) => x.msg_ok === true).length,
      dry_run: dryRun, apenas_ixc_check: apenasCheck,
    };
    return new Response(JSON.stringify({ ok: true, summary, resultados }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    console.error("[renovacao-corrigir-planos-hoje]", e?.stack || e?.message);
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
