// k2cob-prepare-pix: pré-gera o código PIX (copia-e-cola) da parcela mais
// antiga em aberto de um contrato e salva no cache de k2cob_contratos_alvo.
// Deve ser chamado no momento do disparo dos templates D+2 e D+6 para que,
// quando o cliente clicar em "Quero receber o PIX", a resposta seja instantânea
// e jamais dependa de uma chamada ao IXC em tempo real.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { fetchPixForContract } from "../_shared/ixc-pix.ts";
import { notifyAdminsPush } from "../_shared/notify-admins-push.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "method_not_allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
    const IXC_TOKEN = Deno.env.get("DEVLEM1_API_TOKEN") || "";

    const authHeader = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) {
      return new Response(JSON.stringify({ error: "unauthenticated" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const { data: roles } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id);
    const allowed = (roles ?? []).some((r: any) =>
      ["admin", "cobranca", "supervisor"].includes(String(r.role)),
    );
    if (!allowed) {
      return new Response(JSON.stringify({ error: "forbidden" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json().catch(() => ({}));
    const alvoId = body?.alvo_id ? String(body.alvo_id) : null;
    const contractId = body?.contract_id ? String(body.contract_id) : null;
    if (!alvoId && !contractId) {
      return new Response(JSON.stringify({ error: "missing_params" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Localiza o registro alvo
    const q = admin
      .from("k2cob_contratos_alvo")
      .select("id, ixc_contract_id, client_name, phone")
      .limit(1);
    const { data: alvo } = alvoId
      ? await q.eq("id", alvoId).maybeSingle()
      : await q.eq("ixc_contract_id", contractId!).maybeSingle();

    if (!alvo?.ixc_contract_id) {
      return new Response(JSON.stringify({ error: "alvo_not_found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const result = await fetchPixForContract(IXC_TOKEN, (alvo as any).ixc_contract_id);
    const nowIso = new Date().toISOString();

    if (!result.ok || !result.code) {
      await admin
        .from("k2cob_contratos_alvo")
        .update({
          pix_emv: null,
          pix_valor: result.valor ?? null,
          pix_vencimento: result.vencimento ?? null,
          pix_titulo_id: result.tituloId ?? null,
          pix_cached_at: nowIso,
          pix_last_error: result.error ?? "unknown",
        })
        .eq("id", (alvo as any).id);

      await notifyAdminsPush({
        title: "K2Cob: falha ao pré-gerar PIX",
        body: `${(alvo as any).client_name || (alvo as any).phone} — ${result.error || "erro"}`,
        dedupeKey: `k2cob-pix-prep-fail:${(alvo as any).ixc_contract_id}`,
        url: "/k2cob",
      }).catch(() => {});

      return new Response(
        JSON.stringify({ ok: false, error: result.error || "pix_not_generated" }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    await admin
      .from("k2cob_contratos_alvo")
      .update({
        pix_emv: result.code,
        pix_valor: result.valor ?? null,
        pix_vencimento: result.vencimento ?? null,
        pix_titulo_id: result.tituloId ?? null,
        pix_cached_at: nowIso,
        pix_last_error: null,
      })
      .eq("id", (alvo as any).id);

    return new Response(
      JSON.stringify({
        ok: true,
        valor: result.valor,
        vencimento: result.vencimento,
        titulo_id: result.tituloId,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(
      JSON.stringify({ error: "internal", details: String(e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
