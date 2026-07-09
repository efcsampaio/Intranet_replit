// AtlasTemplatePerformance — Breakdown por template (últimas 48h)
// Lê atlas_campaign_leads (disparos por template) + atlas_campaign_events
// (respostas/handoffs/finalizações) + atlas_wa_templates (nome).
// Mostra: template, disparos, respostas, taxa, handoffs, conversões, score.
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { BarChart3, RefreshCw } from "lucide-react";

type Row = {
  templateId: string;
  templateName: string;
  disparos: number;
  respostas: number;
  handoffs: number;
  conversoes: number;
  taxaResposta: number;
  score: number;
};

const WINDOW_HOURS = 48;
const REFRESH_MS = 60_000;

export function AtlasTemplatePerformance() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasAccess, setHasAccess] = useState(true);
  const [lastLoad, setLastLoad] = useState<Date | null>(null);

  const load = useCallback(async () => {
    const since = new Date(Date.now() - WINDOW_HOURS * 3600_000).toISOString();

    // 1. Leads da janela (com template_id)
    const { data: leads, error: leadsErr } = await supabase
      .from("atlas_campaign_leads")
      .select("id, template_id")
      .gte("created_at", since)
      .not("template_id", "is", null);

    if (leadsErr) {
      setHasAccess(false);
      setLoading(false);
      return;
    }

    const leadIds = (leads ?? []).map((l) => l.id);
    const leadToTemplate = new Map<string, string>();
    (leads ?? []).forEach((l) => leadToTemplate.set(l.id, l.template_id as string));

    // 2. Eventos desses leads
    const { data: events } = leadIds.length
      ? await supabase
          .from("atlas_campaign_events")
          .select("campaign_lead_id, event_type")
          .in("campaign_lead_id", leadIds)
      : { data: [] as { campaign_lead_id: string; event_type: string }[] };

    // 3. Nomes dos templates
    const templateIds = Array.from(new Set(leadToTemplate.values()));
    const { data: templates } = templateIds.length
      ? await supabase
          .from("atlas_wa_templates")
          .select("id, meta_name")
          .in("id", templateIds)
      : { data: [] as { id: string; meta_name: string }[] };
    const templateName = new Map<string, string>();
    (templates ?? []).forEach((t) => templateName.set(t.id, t.meta_name));

    // 4. Agrega
    const agg = new Map<
      string,
      { disparos: number; respostas: number; handoffs: number; conversoes: number }
    >();
    templateIds.forEach((id) =>
      agg.set(id, { disparos: 0, respostas: 0, handoffs: 0, conversoes: 0 }),
    );
    // disparos = leads criados no período por template
    (leads ?? []).forEach((l) => {
      const bucket = agg.get(l.template_id as string);
      if (bucket) bucket.disparos += 1;
    });
    // respostas / handoffs / conversões por eventos
    const respondedLeads = new Set<string>();
    const handoffLeads = new Set<string>();
    const convertedLeads = new Set<string>();
    (events ?? []).forEach((e) => {
      const tpl = leadToTemplate.get(e.campaign_lead_id);
      if (!tpl) return;
      if (e.event_type === "pilot_replied") respondedLeads.add(e.campaign_lead_id);
      if (e.event_type === "pilot_confirmed" || e.event_type === "handoff")
        handoffLeads.add(e.campaign_lead_id);
      if (e.event_type === "pilot_finished" || e.event_type === "converted")
        convertedLeads.add(e.campaign_lead_id);
    });
    respondedLeads.forEach((lid) => {
      const tpl = leadToTemplate.get(lid);
      const bucket = tpl && agg.get(tpl);
      if (bucket) bucket.respostas += 1;
    });
    handoffLeads.forEach((lid) => {
      const tpl = leadToTemplate.get(lid);
      const bucket = tpl && agg.get(tpl);
      if (bucket) bucket.handoffs += 1;
    });
    convertedLeads.forEach((lid) => {
      const tpl = leadToTemplate.get(lid);
      const bucket = tpl && agg.get(tpl);
      if (bucket) bucket.conversoes += 1;
    });

    const result: Row[] = Array.from(agg.entries())
      .map(([tid, v]) => {
        const taxa = v.disparos > 0 ? (v.respostas / v.disparos) * 100 : 0;
        const score =
          v.disparos > 0
            ? ((v.respostas + v.handoffs + v.conversoes) / v.disparos) * 100
            : 0;
        return {
          templateId: tid,
          templateName: templateName.get(tid) ?? tid.slice(0, 8),
          disparos: v.disparos,
          respostas: v.respostas,
          handoffs: v.handoffs,
          conversoes: v.conversoes,
          taxaResposta: taxa,
          score,
        };
      })
      .sort((a, b) => b.score - a.score);

    setRows(result);
    setLoading(false);
    setLastLoad(new Date());
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);

  const winnerId = useMemo(() => {
    const withData = rows.filter((r) => r.disparos >= 3);
    if (!withData.length) return null;
    return withData[0].templateId;
  }, [rows]);

  if (!hasAccess) return null;

  return (
    <div className="mt-4 rounded-xl border border-white/10 bg-slate-900/40 p-3">
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-violet-300" />
          <h3 className="text-xs font-semibold text-slate-100 uppercase tracking-wider">
            Performance por template (últimas {WINDOW_HOURS}h)
          </h3>
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-slate-200 disabled:opacity-40"
          title={lastLoad ? `Atualizado ${lastLoad.toLocaleTimeString("pt-BR")}` : ""}
        >
          <RefreshCw className={cn("h-3 w-3", loading && "animate-spin")} />
          Atualizar
        </button>
      </div>

      {rows.length === 0 ? (
        <div className="text-[11px] text-slate-500 py-3 text-center">
          {loading ? "Carregando…" : "Sem disparos com template nas últimas 48h."}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead>
              <tr className="text-left text-slate-500 border-b border-white/10">
                <th className="py-1.5 px-2 font-medium">Template</th>
                <th className="py-1.5 px-2 font-medium text-right">Disparos</th>
                <th className="py-1.5 px-2 font-medium text-right">Respostas</th>
                <th className="py-1.5 px-2 font-medium text-right">Taxa</th>
                <th className="py-1.5 px-2 font-medium text-right">Handoffs</th>
                <th className="py-1.5 px-2 font-medium text-right">Convers.</th>
                <th className="py-1.5 px-2 font-medium text-right">Score</th>
                <th className="py-1.5 px-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const isWinner = r.templateId === winnerId;
                const enoughSample = r.disparos >= 20;
                return (
                  <tr key={r.templateId} className="border-b border-white/5">
                    <td className="py-1.5 px-2 text-slate-200 truncate max-w-[220px]" title={r.templateName}>
                      {r.templateName}
                    </td>
                    <td className="py-1.5 px-2 text-right text-slate-200">{r.disparos}</td>
                    <td className="py-1.5 px-2 text-right text-slate-200">{r.respostas}</td>
                    <td className="py-1.5 px-2 text-right text-slate-200">
                      {r.taxaResposta.toFixed(1).replace(".", ",")}%
                    </td>
                    <td className="py-1.5 px-2 text-right text-slate-200">{r.handoffs}</td>
                    <td className="py-1.5 px-2 text-right text-slate-200">{r.conversoes}</td>
                    <td
                      className={cn(
                        "py-1.5 px-2 text-right font-semibold",
                        r.score >= 40
                          ? "text-emerald-300"
                          : r.score >= 20
                            ? "text-cyan-300"
                            : "text-slate-300",
                      )}
                    >
                      {r.score.toFixed(1).replace(".", ",")}%
                    </td>
                    <td className="py-1.5 px-2">
                      {isWinner && enoughSample ? (
                        <span className="inline-block rounded-full border px-1.5 py-0.5 text-[9px] font-medium bg-emerald-500/15 text-emerald-300 border-emerald-500/30">
                          ⭐ Vencedor
                        </span>
                      ) : !enoughSample ? (
                        <span className="inline-block rounded-full border px-1.5 py-0.5 text-[9px] font-medium bg-amber-500/10 text-amber-300 border-amber-500/30">
                          Amostra pequena
                        </span>
                      ) : (
                        <span className="text-[9px] text-slate-500">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
