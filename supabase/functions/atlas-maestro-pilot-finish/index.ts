// atlas-maestro-pilot-finish — encerra piloto e grava RecommendationHistory.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const ANON = Deno.env.get("SUPABASE_ANON_KEY")!;
    const auth = req.headers.get("Authorization") ?? "";
    const userClient = createClient(SUPABASE_URL, ANON, { global: { headers: { Authorization: auth } } });
    const { data: userRes } = await userClient.auth.getUser();
    const userId = userRes?.user?.id ?? null;

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const { campaign_id } = (await req.json()) as { campaign_id: string };
    const { data: campaign } = await admin.from("atlas_campaigns").select("*").eq("id", campaign_id).maybeSingle();
    if (!campaign) throw new Error("campaign not found");

    const { data: leads } = await admin.from("atlas_campaign_leads").select("status,current_stage").eq("campaign_id", campaign_id);
    const total = leads?.length ?? 0;
    const entregues = (leads ?? []).filter((l: any) => ["entregue", "interagiu", "venceu"].includes(l.current_stage)).length;
    const respostas = (leads ?? []).filter((l: any) => l.current_stage === "interagiu").length;
    const vendas = (leads ?? []).filter((l: any) => l.status === "won").length;
    const receita = vendas * 100; // placeholder — refino futuro por ticket

    await admin.from("atlas_campaigns").update({
      status: "finished",
      pilot_finished_at: new Date().toISOString(),
    }).eq("id", campaign_id);

    await admin.from("atlas_campaign_events").insert({
      campaign_id, event_type: "pilot_finished", payload: { total, entregues, respostas, vendas, receita },
      created_by: userId,
    });

    // Registra na memória
    const started = campaign.pilot_started_at ?? campaign.created_at;
    const tempo = started ? Math.round((Date.now() - new Date(started).getTime()) / 1000) : null;
    await admin.from("atlas_recommendation_history").insert({
      tenant_id: campaign.tenant_id,
      insight_id: null,
      rule_key: "atlas.maestro.pilot",
      categoria: "campanhas",
      modulo: "maestro",
      titulo: `Piloto: ${campaign.name}`,
      motivo: "Encerramento de piloto controlado",
      recomendacao: [{ kind: "run_pilot", label: campaign.name }],
      acao_executada: "Piloto encerrado",
      user_id: userId,
      resultado: "executado",
      resultado_payload: { total, entregues, respostas, vendas, receita, dry_run: !campaign.pilot_confirmed_at },
      recomendado_em: campaign.created_at,
      executado_em: new Date().toISOString(),
      tempo_ate_execucao_s: tempo,
      receita_gerada: receita,
    });

    return new Response(JSON.stringify({ ok: true, total, entregues, respostas, vendas, receita }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
