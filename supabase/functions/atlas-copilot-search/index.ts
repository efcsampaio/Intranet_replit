// atlas-copilot-search — busca estruturada (sem LLM) sobre NAPs, campanhas, bairros e insights.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { query = "", tenant_id = "k2" } = await req.json().catch(() => ({}));
    const q = String(query).trim().toLowerCase();
    const results: any[] = [];

    // intents simples por keyword
    const isNapIntent = /nap|potencial|caixa/.test(q);
    const isCampaignIntent = /campanha|maestro|performance|performando/.test(q);
    const isBairroIntent = /bairro|regi[aã]o|expans[aã]o|oportunidade/.test(q);

    if (isNapIntent || !q) {
      const { data } = await admin.from("atlas_nap_score")
        .select("prefixo_nap, score, componentes").order("score", { ascending: false }).limit(5);
      for (const n of data ?? []) results.push({
        kind: "nap", id: n.prefixo_nap,
        titulo: `${n.prefixo_nap} — score ${Math.round(Number(n.score))}`,
        descricao: `Portas livres: ${(n.componentes as any)?.livres ?? "?"}`,
        target_url: `/atlas/radar-comercial?nap=${encodeURIComponent(n.prefixo_nap)}`,
      });
    }
    if (isCampaignIntent || !q) {
      const { data } = await admin.from("atlas_campaigns")
        .select("id, name, status, metrics_cache").order("created_at", { ascending: false }).limit(5);
      for (const c of data ?? []) {
        const m: any = c.metrics_cache ?? {};
        results.push({
          kind: "campaign", id: c.id,
          titulo: `${c.name} — ${c.status}`,
          descricao: `Interação: ${Math.round((m.taxa_interacao ?? 0) * 100)}%`,
          target_url: `/atlas/maestro?campaign=${c.id}`,
        });
      }
    }
    if (isBairroIntent) {
      const { data } = await admin.from("atlas_campaign_leads")
        .select("lead_ref").limit(200);
      const counts = new Map<string, number>();
      for (const r of data ?? []) {
        const b = (r.lead_ref as any)?.bairro?.toString();
        if (!b) continue;
        counts.set(b, (counts.get(b) ?? 0) + 1);
      }
      [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).forEach(([bairro, n]) => {
        results.push({
          kind: "bairro", id: bairro,
          titulo: `${bairro} — ${n} oportunidades`,
          target_url: `/atlas/radar-comercial?bairro=${encodeURIComponent(bairro)}`,
        });
      });
    }

    return new Response(JSON.stringify({ results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
