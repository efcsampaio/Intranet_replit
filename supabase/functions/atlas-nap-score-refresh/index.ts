// atlas-nap-score-refresh
// Recalcula o Score Comercial (0-100) de todas as NAPs a partir da view
// nap_commercial + fórmula pura documentada. Escrita no cache atlas_nap_score.
//
// Fórmula (v1):
//   base 50
//   + livres        : min(livres, 10) * 2.5       (até +25)
//   + capacidade_disp: (1 - ocupacao_pct/100) * 20 (até +20)
//   + cancelados_prox: min(cancelados_prox_12m, 20) * 0.75 (até +15)
//   - alta ocupação : ocupacao >= 95 => -30
//   zera se: livres = 0, ou sem lat/lng
//   clamp 0..100
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function computeScore(row: any): { score: number; componentes: Record<string, number> } {
  const livres = Number(row.livres) || 0;
  const capacidade = Number(row.capacidade) || 0;
  const ocupacao_pct = row.ocupacao_pct == null ? null : Number(row.ocupacao_pct);
  const cancelados = Number(row.cancelados_prox_12m) || 0;
  const hasGeo = row.lat != null && row.lng != null;

  if (!hasGeo || livres <= 0) {
    return { score: 0, componentes: { base: 0, livres: 0, capacidade_disp: 0, cancelados: 0, penalidade: 0, motivo_zero: !hasGeo ? "sem_geo" : "sem_portas_livres" as any } };
  }

  const c_livres = Math.min(livres, 10) * 2.5;
  const capacidade_disp = ocupacao_pct == null ? 10 : Math.max(0, (1 - ocupacao_pct / 100) * 20);
  const c_cancelados = Math.min(cancelados, 20) * 0.75;
  let penalidade = 0;
  if (ocupacao_pct != null && ocupacao_pct >= 95) penalidade = 30;

  let score = 50 + c_livres + capacidade_disp + c_cancelados - penalidade;
  score = Math.round(Math.max(0, Math.min(100, score)));

  return {
    score,
    componentes: {
      base: 50,
      livres: Math.round(c_livres),
      capacidade_disp: Math.round(capacidade_disp),
      cancelados: Math.round(c_cancelados),
      penalidade,
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const started = Date.now();
  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const PAGE = 1000;
    let from = 0;
    let processed = 0;
    while (true) {
      const { data, error } = await admin
        .from("nap_commercial" as any)
        .select("prefixo_nap, lat, lng, capacidade, livres, ocupacao_pct, cancelados_prox_12m")
        .range(from, from + PAGE - 1);
      if (error) throw error;
      const rows = (data as any[]) ?? [];
      if (rows.length === 0) break;

      const upserts = rows.map((r) => {
        const s = computeScore(r);
        return {
          prefixo_nap: r.prefixo_nap,
          score: s.score,
          componentes: s.componentes,
          computed_at: new Date().toISOString(),
        };
      });
      const { error: upErr } = await admin
        .from("atlas_nap_score" as any)
        .upsert(upserts, { onConflict: "prefixo_nap" });
      if (upErr) throw upErr;
      processed += rows.length;
      if (rows.length < PAGE) break;
      from += PAGE;
    }
    return new Response(JSON.stringify({ ok: true, processed, duration_ms: Date.now() - started }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("[atlas-nap-score-refresh] fatal:", e);
    return new Response(JSON.stringify({ error: String((e as Error)?.message ?? e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
