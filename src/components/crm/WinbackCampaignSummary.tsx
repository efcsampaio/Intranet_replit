import { useMemo } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { Megaphone, TrendingUp, Trophy } from "lucide-react";

import type { StatusWinback } from "./AdminChurnCampaign";

interface CampaignLite {
  id: string;
  sent_at: string | null;
  cancellation_date: string;
  status_winback: StatusWinback;
}

interface Props {
  campaigns: CampaignLite[];
  selectedDay: string | null;
  onSelectDay: (day: string | null) => void;
}

interface Bucket {
  key: string; // yyyy-MM-dd
  date: Date;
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

export function WinbackCampaignSummary({ campaigns, selectedDay, onSelectDay }: Props) {
  const buckets = useMemo<Bucket[]>(() => {
    const map = new Map<string, Bucket>();
    campaigns.forEach((c) => {
      const ref = c.sent_at ?? c.cancellation_date;
      if (!ref) return;
      const d = new Date(ref);
      if (isNaN(d.getTime())) return;
      const key = format(d, "yyyy-MM-dd");
      let b = map.get(key);
      if (!b) {
        b = {
          key,
          date: new Date(d.getFullYear(), d.getMonth(), d.getDate()),
          total: 0,
          counts: { nao_acionado: 0, acionado: 0, respondeu: 0, interesse: 0, em_negociacao: 0, sem_interesse: 0, sem_resposta: 0, recuperado: 0 },
        };
        map.set(key, b);
      }
      b.total += 1;
      b.counts[c.status_winback] = (b.counts[c.status_winback] ?? 0) + 1;
    });
    return Array.from(map.values()).sort((a, b) => b.date.getTime() - a.date.getTime());
  }, [campaigns]);

  if (buckets.length === 0) return null;

  return (
    <div className="rounded-2xl bg-slate-900/60 border border-white/10 p-5 backdrop-blur space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <Megaphone className="w-5 h-5 text-k2-cyan" />
          <div>
            <h3 className="text-base font-semibold text-slate-100">Campanhas por lote</h3>
            <p className="text-xs text-slate-400">
              Cada lote agrupa os clientes acionados pela Elis no mesmo dia. Clique em uma campanha para filtrar abaixo.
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

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {buckets.map((b) => {
          const respostas = b.counts.respondeu + b.counts.interesse + b.counts.recuperado;
          const taxaResposta = b.total > 0 ? Math.round((respostas / b.total) * 100) : 0;
          const taxaRecuperados = b.total > 0 ? Math.round((b.counts.recuperado / b.total) * 100) : 0;
          const isActive = selectedDay === b.key;
          return (
            <button
              key={b.key}
              type="button"
              onClick={() => onSelectDay(isActive ? null : b.key)}
              className={cn(
                "group text-left rounded-xl border p-3 bg-slate-950/40 transition-all duration-200 hover:border-k2-cyan/40 hover:bg-slate-900/70",
                isActive ? "border-k2-cyan/60 bg-k2-cyan/[0.06] shadow-[0_0_18px_rgba(0,217,163,0.15)]" : "border-white/10",
              )}
            >
              <div className="flex items-start justify-between gap-2 mb-2">
                <div>
                  <div className="text-sm font-semibold text-slate-100">
                    Campanha {format(b.date, "dd/MM/yy", { locale: ptBR })}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {b.total} {b.total === 1 ? "cliente" : "clientes"}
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

              <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] text-slate-400">
                {ALL_STATUSES.filter((s) => b.counts[s] > 0).map((s) => (
                  <span key={s} className="inline-flex items-center gap-1">
                    <span className={cn("inline-block w-2 h-2 rounded-full", STATUS_COLORS[s])} />
                    {STATUS_LABELS[s]} <span className="text-slate-300 tabular-nums">{b.counts[s]}</span>
                  </span>
                ))}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
