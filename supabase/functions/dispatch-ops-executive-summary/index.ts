// dispatch-ops-executive-summary
// Retorna o resumo executivo do dia (Cecília / renovação) com números vivos.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

const BULK_PLANOS = ["400 MEGAS", "400 MEGAS PLUS", "200 MEGAS PLUS", "200 MEGAS"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;

  try {
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    // Auth: admin/supervisor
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

    const hojeISO = new Date().toISOString().slice(0, 10);

    // --- Bulk-pilot: virgens disparáveis por plano ---
    const bulkPlanos: Array<{ plano_nome: string; virgens_disparaveis: number; reciclagem_em_negociacao: number; is_virgem_ativo: boolean }> = [];
    for (const plano of BULK_PLANOS) {
      const { count: virgens } = await admin
        .from("contratos_renovacao")
        .select("id", { count: "exact", head: true })
        .eq("plano_nome", plano)
        .eq("status_negociacao", "pendente")
        .eq("status_contrato", "A")
        .eq("status_internet", "A")
        .not("cliente_telefone", "is", null)
        .not("data_expiracao", "is", null)
        .lte("data_expiracao", hojeISO);

      const { count: recEmNeg } = await admin
        .from("contratos_renovacao")
        .select("id", { count: "exact", head: true })
        .eq("plano_nome", plano)
        .eq("status_negociacao", "em_negociacao")
        .eq("status_contrato", "A")
        .eq("status_internet", "A")
        .not("cliente_telefone", "is", null);

      bulkPlanos.push({
        plano_nome: plano,
        virgens_disparaveis: virgens ?? 0,
        reciclagem_em_negociacao: recEmNeg ?? 0,
        is_virgem_ativo: (virgens ?? 0) > 0,
      });
    }
    const totalVirgens = bulkPlanos.reduce((s, p) => s + p.virgens_disparaveis, 0);

    // --- Segunda chamada: elegíveis hoje ---
    const nowMs = Date.now();
    const janelaMin = new Date(nowMs - 168 * 3600_000).toISOString();
    const janelaMax = new Date(nowMs - 24 * 3600_000).toISOString();

    // Contratos abertos com ultimo_contato_at em [24h..168h]
    const { data: abertos } = await admin
      .from("contratos_renovacao")
      .select("id")
      .not("ultimo_contato_at", "is", null)
      .gte("ultimo_contato_at", janelaMin)
      .lte("ultimo_contato_at", janelaMax)
      .not("status_negociacao", "in", "(renovado,perdido,cancelado,descartado)");
    const idsAbertos = new Set((abertos ?? []).map((r: any) => r.id));

    // Já receberam 2ª chamada
    const { data: segundas } = await admin
      .from("renovacao_outreach")
      .select("renovacao_id, metadata")
      .eq("persona", "Cecilia")
      .contains("metadata", { kind: "segunda_chamada" } as any);
    const alreadySecond = new Set((segundas ?? []).map((r: any) => r.renovacao_id));

    let elegiveis2a = 0;
    for (const id of idsAbertos) if (!alreadySecond.has(id)) elegiveis2a++;

    // --- Crons ativos ---
    const { data: cronsRaw } = await admin
      .schema("cron" as any)
      .from("job")
      .select("jobname, schedule, active")
      .ilike("jobname", "renovacao-%");
    const crons = (cronsRaw ?? []).filter((j: any) => j.active !== false);

    const reengajamentoJobs = crons
      .filter((j: any) =>
        /reengajar|nudge|encerrar|segunda-chamada/i.test(String(j.jobname))
      )
      .map((j: any) => ({ jobname: j.jobname, schedule: j.schedule }));

    const enrichJobs = crons
      .filter((j: any) => /enrich/i.test(String(j.jobname)))
      .map((j: any) => ({ jobname: j.jobname, schedule: j.schedule }));

    // --- Projeção ---
    const bulkCeiling = 480; // 12 execuções × 40
    const segundaCeiling = 1350; // 9 × 150
    const projBulk = Math.min(bulkCeiling, totalVirgens + bulkPlanos.reduce((s, p) => s + (p.is_virgem_ativo ? 0 : p.reciclagem_em_negociacao), 0));
    const projSegunda = Math.min(segundaCeiling, elegiveis2a);

    return new Response(JSON.stringify({
      ok: true,
      generated_at: new Date().toISOString(),
      bulk_pilot: {
        window_label: "09h–20h SP · seg–sáb",
        ceiling: bulkCeiling,
        planos: bulkPlanos,
        total_virgens: totalVirgens,
      },
      segunda_chamada: {
        window_label: "09h–17h SP · seg–sex",
        ceiling: segundaCeiling,
        elegiveis_hoje: elegiveis2a,
      },
      reengajamento_jobs: reengajamentoJobs,
      enrich_noturno: enrichJobs,
      projecao: {
        bulk: Math.min(bulkCeiling, projBulk || bulkCeiling),
        segunda: projSegunda,
        total: Math.min(bulkCeiling, projBulk || bulkCeiling) + projSegunda,
      },
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("[dispatch-ops-executive-summary] error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
