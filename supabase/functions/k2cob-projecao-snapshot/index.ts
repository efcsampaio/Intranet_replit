// Snapshot diário da Projeção do próximo mês (K2Cob)
// Grava em k2cob_projecao_snapshots os valores atuais das 4 fontes
// para o mês corrente E o próximo mês (mesma lógica do hook useK2CobProjecoes).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const FONTES = ["mudanca_endereco", "inadimplencia", "insatisfacao", "outros"] as const;

function saoPauloToday(): { y: number; m: number; d: number; iso: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [y, m, d] = parts.split("-").map(Number);
  return { y, m, d, iso: parts };
}

function addMonth(y: number, m: number, delta: number) {
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1 };
}

async function buildRowsForMonth(supabase: ReturnType<typeof createClient>, ano: number, mes: number, snapshot_date: string) {
  const [storedRes, autoRes] = await Promise.all([
    supabase
      .from("k2cob_projecoes_mensais")
      .select("fonte, projetado_cancel, projetado_retido, real_cancel, real_retido")
      .eq("ano", ano)
      .eq("mes", mes),
    supabase.rpc("k2cob_projecao_inadimplencia", { p_ano: ano, p_mes: mes }),
  ]);

  const stored = new Map<string, any>();
  for (const r of (storedRes.data as any[]) ?? []) stored.set(r.fonte, r);

  const auto = ((autoRes.data as any[]) ?? [])[0] ?? { proj_cancel: 0, real_cancel: 0, real_retido: 0 };
  const autoProjCancel = Number(auto.proj_cancel ?? 0);
  const autoRealCancel = Number(auto.real_cancel ?? 0);
  const autoRealRetido = Number(auto.real_retido ?? 0);

  return FONTES.map((fonte) => {
    if (fonte === "inadimplencia") {
      return {
        snapshot_date,
        ano,
        mes,
        fonte,
        projetado_cancel: autoProjCancel,
        projetado_retido: autoProjCancel,
        real_cancel: autoRealCancel,
        real_retido: autoRealRetido,
      };
    }
    const s = stored.get(fonte) ?? {};
    return {
      snapshot_date,
      ano,
      mes,
      fonte,
      projetado_cancel: Number(s.projetado_cancel ?? 0),
      projetado_retido: Number(s.projetado_retido ?? 0),
      real_cancel: Number(s.real_cancel ?? 0),
      real_retido: Number(s.real_retido ?? 0),
    };
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const today = saoPauloToday();
    const cur = { y: today.y, m: today.m };
    const nxt = addMonth(cur.y, cur.m, 1);

    const [curRows, nxtRows] = await Promise.all([
      buildRowsForMonth(supabase, cur.y, cur.m, today.iso),
      buildRowsForMonth(supabase, nxt.y, nxt.m, today.iso),
    ]);
    const rows = [...curRows, ...nxtRows];

    const { error } = await supabase
      .from("k2cob_projecao_snapshots")
      .upsert(rows, { onConflict: "snapshot_date,ano,mes,fonte" });

    if (error) throw error;

    return new Response(
      JSON.stringify({ ok: true, snapshot_date: today.iso, inserted: rows.length }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("projecao-snapshot error", e);
    return new Response(
      JSON.stringify({ ok: false, error: String((e as Error)?.message ?? e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
