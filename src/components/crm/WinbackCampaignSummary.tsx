import { useMemo, useState } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { Megaphone, TrendingUp, Trophy, PauseCircle, PlayCircle, XCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";

import type { StatusWinback } from "./AdminChurnCampaign";

export type CampaignLifecycle = "ativa" | "pausada" | "encerrada";

interface CampaignLite {
  id: string;
  sent_at: string | null;
  cancellation_date: string;
  status_winback: StatusWinback;
  campaign_label?: string | null;
  campaign_lifecycle?: CampaignLifecycle | null;
}

interface Props {
  campaigns: CampaignLite[];
  selectedDay: string | null;
  onSelectDay: (day: string | null) => void;
  onChanged?: () => void;
  onOpenClients?: (bucket: { label: string; ids: string[] }) => void;
}

interface Bucket {
  key: string; // label OR yyyy-MM-dd fallback
  groupKey: string; // yyyy-MM-dd para filtro existente
  label: string;
  date: Date;
  lifecycle: CampaignLifecycle;
  ids: string[];
  total: number;
  counts: Record<StatusWinback, number>;
}

const STATUS_COLORS: Record<StatusWinback, string> = {
  nao_acionado: "bg-slate-500/70",
  acionado: "bg-k2-blue-accent/80",
  respondeu: "bg-k2-cyan/80",
  interesse: "bg-amber-400/80",
  em_negociacao: "bg-violet-400/80",
  sem_interesse: "bg-rose-400/80",
  sem_resposta: "bg-slate-400/60",
  recuperado: "bg-emerald-400/90",
};

const STATUS_LABELS: Record<StatusWinback, string> = {
  nao_acionado: "Não acionado",
  acionado: "Acionado",
  respondeu: "Respondeu",
  interesse: "Interesse",
  em_negociacao: "Em negociação",
  sem_interesse: "Sem interesse",
  sem_resposta: "Sem resposta",
  recuperado: "Recuperado",
};

const ALL_STATUSES: StatusWinback[] = [
  "nao_acionado", "acionado", "respondeu", "interesse", "em_negociacao", "sem_interesse", "sem_resposta", "recuperado",
];

const LIFECYCLE_META: Record<CampaignLifecycle, { label: string; cls: string; dot: string }> = {
  ativa: { label: "Ativa", cls: "border-emerald-400/40 bg-emerald-400/10 text-emerald-300", dot: "bg-emerald-400" },
  pausada: { label: "Pausada", cls: "border-amber-400/40 bg-amber-400/10 text-amber-300", dot: "bg-amber-400" },
  encerrada: { label: "Encerrada", cls: "border-slate-400/30 bg-slate-500/10 text-slate-300", dot: "bg-slate-400" },
};

export function WinbackCampaignSummary({ campaigns, selectedDay, onSelectDay, onChanged, onOpenClients }: Props) {
  const [lifecycleFilter, setLifecycleFilter] = useState<"todas" | CampaignLifecycle>("ativa");
  const [busyId, setBusyId] = useState<string | null>(null);

  const buckets = useMemo<Bucket[]>(() => {
    const map = new Map<string, Bucket>();
    campaigns.forEach((c) => {
      const ref = c.sent_at ?? c.cancellation_date;
      if (!ref) return;
      const d = new Date(ref);
      if (isNaN(d.getTime())) return;
      const dayKey = format(d, "yyyy-MM-dd");
      const label = (c.campaign_label && c.campaign_label.trim()) || `Campanha ${format(d, "dd/MM/yy", { locale: ptBR })}`;
      const key = `${label}__${dayKey}`;
      let b = map.get(key);
      if (!b) {
        b = {
          key,
          groupKey: dayKey,
          label,
          date: new Date(d.getFullYear(), d.getMonth(), d.getDate()),
          lifecycle: (c.campaign_lifecycle as CampaignLifecycle) ?? "ativa",
          ids: [],
          total: 0,
          counts: { nao_acionado: 0, acionado: 0, respondeu: 0, interesse: 0, em_negociacao: 0, sem_interesse: 0, sem_resposta: 0, recuperado: 0 },
        };
        map.set(key, b);
      }
      b.total += 1;
      b.ids.push(c.id);
      b.counts[c.status_winback] = (b.counts[c.status_winback] ?? 0) + 1;
      // Se algum membro está pausado/encerrado, prevalece o "mais avançado" do ciclo
      const lc = (c.campaign_lifecycle as CampaignLifecycle) ?? "ativa";
      if (lc === "encerrada") b.lifecycle = "encerrada";
      else if (lc === "pausada" && b.lifecycle !== "encerrada") b.lifecycle = "pausada";
    });
    return Array.from(map.values()).sort((a, b) => b.date.getTime() - a.date.getTime());
  }, [campaigns]);

  const filteredBuckets = useMemo(
    () => (lifecycleFilter === "todas" ? buckets : buckets.filter((b) => b.lifecycle === lifecycleFilter)),
    [buckets, lifecycleFilter],
  );

  const lifecycleCounts = useMemo(() => {
    const c = { ativa: 0, pausada: 0, encerrada: 0 };
    buckets.forEach((b) => { c[b.lifecycle] += 1; });
    return c;
  }, [buckets]);

  const updateLifecycle = async (b: Bucket, next: CampaignLifecycle) => {
    setBusyId(b.key);
    const { error } = await supabase
      .from("churn_campaigns")
      .update({ campaign_lifecycle: next })
      .in("id", b.ids);
    setBusyId(null);
    if (error) {
      toast({ title: "Erro ao atualizar campanha", description: error.message, variant: "destructive" });
      return;
    }
    toast({
      title: next === "pausada" ? "Campanha pausada ⏸" : next === "encerrada" ? "Campanha encerrada" : "Campanha reativada ▶",
    });
    onChanged?.();
  };

  if (buckets.length === 0) return null;

  return (
    <div className="rounded-2xl bg-slate-900/60 border border-white/10 p-5 backdrop-blur space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <Megaphone className="w-5 h-5 text-k2-cyan" />
          <div>
            <h3 className="text-base font-semibold text-slate-100">Campanhas por lote</h3>
            <p className="text-xs text-slate-400">
              Cada lote agrupa os clientes acionados pela Elis. Pause, encerre ou clique em uma campanha para filtrar abaixo.
            </p>
          </div>
        </div>
        {selectedDay && (
          <button
            type="button"
            onClick={() => onSelectDay(null)}
            className="rounded-full border border-k2-cyan/40 bg-k2-cyan/10 px-3 py-1 text-[11px] text-k2-cyan hover:bg-k2-cyan/20 transition-colors"
          >
            Limpar filtro de campanha
          </button>
        )}
      </div>

      {/* Filtros por ciclo de vida */}
      <div className="flex flex-wrap gap-1.5">
        {([
          { k: "todas", l: "Todas", c: buckets.length },
          { k: "ativa", l: "Ativas", c: lifecycleCounts.ativa },
          { k: "pausada", l: "Pausadas", c: lifecycleCounts.pausada },
          { k: "encerrada", l: "Encerradas", c: lifecycleCounts.encerrada },
        ] as const).map((opt) => {
          const active = lifecycleFilter === opt.k;
          return (
            <button
              key={opt.k}
              type="button"
              onClick={() => setLifecycleFilter(opt.k as any)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-all",
                active
                  ? "border-k2-cyan/60 bg-k2-cyan/10 text-k2-cyan"
                  : "border-white/10 bg-slate-900/60 text-slate-300 hover:border-white/20 hover:text-slate-100",
              )}
            >
              {opt.l}
              <span className="text-[10px] text-slate-400 tabular-nums">{opt.c}</span>
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {filteredBuckets.map((b) => {
          const respostas = b.counts.respondeu + b.counts.interesse + b.counts.em_negociacao + b.counts.recuperado;
          const taxaResposta = b.total > 0 ? Math.round((respostas / b.total) * 100) : 0;
          const taxaRecuperados = b.total > 0 ? Math.round((b.counts.recuperado / b.total) * 100) : 0;
          // Conclusão = clientes que chegaram a um desfecho (sem_interesse + sem_resposta + recuperado)
          const concluidos = b.counts.sem_interesse + b.counts.sem_resposta + b.counts.recuperado;
          const pctConclusao = b.total > 0 ? Math.round((concluidos / b.total) * 100) : 0;
          const isActive = selectedDay === b.groupKey;
          const lifeMeta = LIFECYCLE_META[b.lifecycle];
          const isBusy = busyId === b.key;
          return (
            <div
              key={b.key}
              className={cn(
                "group rounded-xl border p-3 bg-slate-950/40 transition-all duration-200",
                isActive ? "border-k2-cyan/60 bg-k2-cyan/[0.06] shadow-[0_0_18px_rgba(0,217,163,0.15)]" : "border-white/10 hover:border-k2-cyan/40 hover:bg-slate-900/70",
                b.lifecycle === "encerrada" && "opacity-70",
              )}
            >
              <button
                type="button"
                onClick={() => onOpenClients ? onOpenClients({ label: b.label, ids: b.ids }) : onSelectDay(isActive ? null : b.groupKey)}
                className="w-full text-left"
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={cn("inline-block w-1.5 h-1.5 rounded-full", lifeMeta.dot)} />
                      <span className="text-sm font-semibold text-slate-100 truncate" title={b.label}>{b.label}</span>
                      <span className={cn("inline-flex items-center rounded-full border px-1.5 py-0.5 text-[9px] font-medium", lifeMeta.cls)}>
                        {lifeMeta.label}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">
                      {format(b.date, "dd/MM/yy", { locale: ptBR })} · {b.total} {b.total === 1 ? "cliente" : "clientes"}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-0.5 text-[10px]">
                    <span className="inline-flex items-center gap-1 text-k2-cyan">
                      <TrendingUp className="w-3 h-3" /> {taxaResposta}% resp.
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <Trophy className="w-3 h-3" /> {taxaRecuperados}% rec.
                    </span>
                  </div>
                </div>

                {/* Barra empilhada de status */}
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800/80 flex">
                  {ALL_STATUSES.map((s) => {
                    const v = b.counts[s];
                    if (!v) return null;
                    const pct = (v / b.total) * 100;
                    return (
                      <div
                        key={s}
                        className={cn("h-full", STATUS_COLORS[s])}
                        style={{ width: `${pct}%` }}
                        title={`${STATUS_LABELS[s]}: ${v}`}
                      />
                    );
                  })}
                </div>

                {/* Conclusão */}
                <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
                  <span>Conclusão da campanha</span>
                  <span className="text-slate-200 tabular-nums">{pctConclusao}% ({concluidos}/{b.total})</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/60 mt-1">
                  <div
                    className="h-full bg-gradient-to-r from-k2-cyan via-emerald-400 to-emerald-500 transition-all"
                    style={{ width: `${pctConclusao}%` }}
                  />
                </div>

                <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] text-slate-400">
                  {ALL_STATUSES.filter((s) => b.counts[s] > 0).map((s) => (
                    <span key={s} className="inline-flex items-center gap-1">
                      <span className={cn("inline-block w-2 h-2 rounded-full", STATUS_COLORS[s])} />
                      {STATUS_LABELS[s]} <span className="text-slate-300 tabular-nums">{b.counts[s]}</span>
                    </span>
                  ))}
                </div>
              </button>

              {/* Ações ciclo de vida */}
              <div className="mt-3 pt-2 border-t border-white/5 flex items-center gap-1.5 justify-end">
                {b.lifecycle === "ativa" && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isBusy}
                      onClick={(e) => { e.stopPropagation(); updateLifecycle(b, "pausada"); }}
                      className="h-7 px-2 text-[11px] text-amber-300 hover:bg-amber-500/10 hover:text-amber-200"
                    >
                      {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <PauseCircle className="w-3 h-3 mr-1" />} Pausar
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isBusy}
                      onClick={(e) => { e.stopPropagation(); updateLifecycle(b, "encerrada"); }}
                      className="h-7 px-2 text-[11px] text-rose-300 hover:bg-rose-500/10 hover:text-rose-200"
                    >
                      <XCircle className="w-3 h-3 mr-1" /> Encerrar
                    </Button>
                  </>
                )}
                {b.lifecycle === "pausada" && (
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isBusy}
                      onClick={(e) => { e.stopPropagation(); updateLifecycle(b, "ativa"); }}
                      className="h-7 px-2 text-[11px] text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200"
                    >
                      {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <PlayCircle className="w-3 h-3 mr-1" />} Reativar
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={isBusy}
                      onClick={(e) => { e.stopPropagation(); updateLifecycle(b, "encerrada"); }}
                      className="h-7 px-2 text-[11px] text-rose-300 hover:bg-rose-500/10 hover:text-rose-200"
                    >
                      <XCircle className="w-3 h-3 mr-1" /> Encerrar
                    </Button>
                  </>
                )}
                {b.lifecycle === "encerrada" && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={isBusy}
                    onClick={(e) => { e.stopPropagation(); updateLifecycle(b, "ativa"); }}
                    className="h-7 px-2 text-[11px] text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200"
                  >
                    {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <PlayCircle className="w-3 h-3 mr-1" />} Reabrir
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
