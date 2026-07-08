// atlas-reposition-leads-scheduler
// Cron: a cada 6h reprocessa oportunidades enriquecidas cuja janela de
// reposicionamento venceu. Para cada lead:
//  1. Reseta a linha em atlas_campaign_leads para 'pending' (fica elegível
//     ao próximo lote do atlas-maestro-pilot-dispatch-batch).
//  2. Muda a oportunidade para status='NOVO' (o dispatch-batch move para
//     EM_QUALIFICACAO_ELIS quando envia o novo template) e limpa
//     first_contact_at, mantendo TODOS os campos enriquecidos.
//  3. Incrementa reposition_count e grava last_repositioned_at.
//  4. Aciona atlas-maestro-pilot-tick para acelerar o próximo lote.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const body = await req.json().catch(() => ({}));
    const limit = Math.max(1, Math.min(Number(body?.limit ?? 100), 500));
    const nowIso = new Date().toISOString();

    const { data: dueOpps, error: qErr } = await admin
      .from("atlas_opportunities")
      .select("id, cpf, nap_id, campaign_id, willingness_to_change, reposition_count, whatsapp, telefone")
      .eq("status", "ENRIQUECIDO_AGUARDANDO_REPOSICIONAMENTO")
      .lte("reposition_scheduled_at", nowIso)
      .order("reposition_scheduled_at", { ascending: true })
      .limit(limit);
    if (qErr) throw qErr;

    const opps = dueOpps ?? [];
    const results: any[] = [];
    const campaignsTouched = new Set<string>();

    for (const opp of opps as any[]) {
      const cpf = String(opp.cpf ?? "").replace(/\D+/g, "");
      if (!cpf || !opp.campaign_id) {
        results.push({ id: opp.id, skipped: "missing_cpf_or_campaign" });
        continue;
      }

      // 1) Localiza o lead na campanha e reseta para pending.
      const { data: leadRows } = await admin
        .from("atlas_campaign_leads")
        .select("id, lead_ref, status, attempts")
        .eq("campaign_id", opp.campaign_id)
        .limit(50);
      const target = (leadRows ?? []).find((l: any) => {
        const ref: any = l.lead_ref ?? {};
        return String(ref.cpf ?? "").replace(/\D+/g, "") === cpf;
      });

      if (!target) {
        results.push({ id: opp.id, skipped: "campaign_lead_not_found" });
        continue;
      }

      await admin.from("atlas_campaign_leads").update({
        status: "pending",
        current_stage: null,
        fail_reason: null,
        last_interaction_at: null,
      }).eq("id", target.id);

      // 2) Muda opp para NOVO para o dispatch pegar. Mantém TODOS os campos enriquecidos.
      const nextCount = (opp.reposition_count ?? 0) + 1;
      await admin.from("atlas_opportunities").update({
        status: "NOVO",
        first_contact_at: null,
        reposition_scheduled_at: null,
        reposition_count: nextCount,
        last_repositioned_at: nowIso,
        updated_at: nowIso,
      }).eq("id", opp.id);

      // 3) Timeline
      await admin.from("atlas_timeline_events").insert({
        opportunity_id: opp.id,
        event_type: "lead_reposicionado",
        payload: {
          reposition_count: nextCount,
          willingness_to_change: opp.willingness_to_change,
        },
        created_at: nowIso,
      });

      campaignsTouched.add(String(opp.campaign_id));
      results.push({ id: opp.id, ok: true, reposition_count: nextCount });
    }

    // 4) Aciona o dispatcher para acelerar (não bloqueia)
    if (campaignsTouched.size > 0) {
      fetch(`${SUPABASE_URL}/functions/v1/atlas-maestro-pilot-tick`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${SERVICE_ROLE}`,
        },
        body: JSON.stringify({}),
      }).catch((e) => console.warn("[reposition] tick trigger falhou:", e));
    }

    return new Response(JSON.stringify({
      ok: true,
      due: opps.length,
      repositioned: results.filter((r) => r.ok).length,
      campaigns_touched: Array.from(campaignsTouched),
      results,
    }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[atlas-reposition-scheduler] fatal:", msg);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
