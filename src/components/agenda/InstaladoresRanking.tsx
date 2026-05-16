import { useEffect, useMemo, useState } from "react";
import { Trophy, Calendar as CalendarIcon, Loader2, UserCog, Clock, TrendingUp, Users } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { format, startOfMonth, endOfMonth } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { glassCardClass, sectionTitleClass, cardLabelClass } from "@/lib/theme";

type Cliente = {
  contrato_id: string;
  client_id: string;
  client_name: string;
  data_ativacao: string;
  plan_name: string | null;
  plan_value: number | null;
  duration_min: number | null;
};

type RankingItem = {
  tecnico_id: string;
  tecnico_name: string;
  total: number;
  active_days: number;
  avg_per_day: number;
  avg_duration_min: number | null;
  total_plan_value: number;
  clients: Cliente[];
};

type Raw = {
  id: string;
  os_id: string | null;
  client_id: string | null;
  client_name: string | null;
  tecnico_id: string | null;
  tecnico_name: string | null;
  scheduled_at: string | null;
  status_ixc: string | null;
  status_contato: string | null;
  updated_at: string | null;
};

const fmtMoney = (n: number | null | undefined) =>
  typeof n === "number"
    ? n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
    : "—";

const fmtMin = (n: number | null | undefined) => {
  if (typeof n !== "number") return "—";
  const h = Math.floor(n / 60);
  const m = n % 60;
  return h > 0 ? `${h}h ${m}min` : `${m}min`;
};

export default function InstaladoresRanking() {
  const today = new Date();
  const [from, setFrom] = useState<string>(format(startOfMonth(today), "yyyy-MM-dd"));
  const [to, setTo] = useState<string>(format(today, "yyyy-MM-dd"));
  const [openId, setOpenId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;

  const { data: rows, isFetching, refetch } = useQuery<Raw[]>({
    queryKey: ["instaladores-ranking-local", from, to],
    staleTime: 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("installation_contacts")
        .select(
          "id, os_id, client_id, client_name, tecnico_id, tecnico_name, scheduled_at, status_ixc, status_contato, updated_at",
        )
        .gte("scheduled_at", `${from}T00:00:00`)
        .lte("scheduled_at", `${to}T23:59:59`);
      if (error) throw error;
      return (data ?? []) as Raw[];
    },
  });

  useEffect(() => { refetch(); }, [from, to, refetch]);

  const ranking = useMemo<RankingItem[]>(() => {
    const list = rows ?? [];
    const EXCLUDED_NAMES = new Set([
      "a - instalação - k2",
      "a - instalacao - k2",
      "noc ausentes",
      "a - instalação - argo",
      "a - instalacao - argo",
    ]);
    const isExcluded = (name: string | null | undefined) => {
      const n = (name ?? "").trim().toLowerCase();
      return EXCLUDED_NAMES.has(n);
    };
    const byTec = new Map<string, { id: string; name: string; rows: Raw[] }>();
    for (const r of list) {
      if (!r.tecnico_id && !r.tecnico_name) continue;
      if (isExcluded(r.tecnico_name)) continue;
      const key = (r.tecnico_id || r.tecnico_name || "sem_tecnico").toString();
      const name = r.tecnico_name || (r.tecnico_id ? `Técnico ${r.tecnico_id}` : "Sem técnico");
      const entry = byTec.get(key) ?? { id: key, name, rows: [] };
      entry.rows.push(r);
      byTec.set(key, entry);
    }

    const items: RankingItem[] = Array.from(byTec.values()).map((g) => {
      const days = new Set(
        g.rows
          .map((r) => (r.scheduled_at ?? "").slice(0, 10))
          .filter(Boolean),
      );
      const active_days = days.size || 1;
      const clients: Cliente[] = g.rows
        .map((r) => ({
          contrato_id: r.os_id ?? "",
          client_id: r.client_id ?? "",
          client_name: r.client_name ?? "—",
          data_ativacao: (r.scheduled_at ?? "").slice(0, 10),
          plan_name: null,
          plan_value: null,
          duration_min: null,
        }))
        .sort((a, b) => (b.data_ativacao ?? "").localeCompare(a.data_ativacao ?? ""));

      return {
        tecnico_id: g.id,
        tecnico_name: g.name,
        total: g.rows.length,
        active_days,
        avg_per_day: g.rows.length / active_days,
        avg_duration_min: null,
        total_plan_value: 0,
        clients,
      };
    });

    return items.sort((a, b) => b.total - a.total);
  }, [rows]);

  const total = ranking.reduce((acc, r) => acc + r.total, 0);
  const selected = ranking.find((r) => r.tecnico_id === openId) ?? null;
  const totalPages = Math.max(1, Math.ceil(ranking.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedRanking = ranking.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  useEffect(() => { setPage(1); }, [from, to]);

  const setPreset = (kind: "hoje" | "mes" | "30d") => {
    const t = new Date();
    if (kind === "hoje") {
      const d = format(t, "yyyy-MM-dd");
      setFrom(d); setTo(d);
    } else if (kind === "mes") {
      setFrom(format(startOfMonth(t), "yyyy-MM-dd"));
      setTo(format(endOfMonth(t), "yyyy-MM-dd"));
    } else {
      const start = new Date(t.getTime() - 30 * 86400000);
      setFrom(format(start, "yyyy-MM-dd"));
      setTo(format(t, "yyyy-MM-dd"));
    }
  };

  return (
    <div className={glassCardClass + " !px-4 !py-4 sm:!px-6 sm:!py-5 animate-fade-in"}>
      <div className="flex items-center justify-between flex-wrap gap-3 mb-4">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15">
            <Trophy className="h-4 w-4 text-amber-400" />
          </span>
          <div>
            <h2 className={sectionTitleClass}>Ranking de instaladores</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Performance por técnico no período · {total} instalação{total !== 1 ? "ões" : ""}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-2 py-1.5">
            <CalendarIcon className="h-3.5 w-3.5 text-slate-400" />
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="bg-transparent text-xs text-slate-200 outline-none"
            />
            <span className="text-slate-500 text-xs">até</span>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="bg-transparent text-xs text-slate-200 outline-none"
            />
          </div>
          <div className="inline-flex rounded-xl border border-white/10 bg-white/[0.03] p-1">
            <button onClick={() => setPreset("hoje")} className="px-2.5 py-1 text-[11px] rounded-lg text-slate-300 hover:bg-white/10">Hoje</button>
            <button onClick={() => setPreset("mes")} className="px-2.5 py-1 text-[11px] rounded-lg text-slate-300 hover:bg-white/10">Mês</button>
            <button onClick={() => setPreset("30d")} className="px-2.5 py-1 text-[11px] rounded-lg text-slate-300 hover:bg-white/10">30 dias</button>
          </div>
        </div>
      </div>

      {isFetching && ranking.length === 0 ? (
        <div className="flex items-center justify-center py-10 text-slate-400 text-sm gap-2">
          <Loader2 className="h-4 w-4 animate-spin" /> Calculando ranking…
        </div>
      ) : ranking.length === 0 ? (
        <div className="rounded-xl border border-white/10 bg-slate-900/60 px-4 py-8 text-center text-slate-500 text-sm">
          Nenhuma instalação encontrada no período.
        </div>
      ) : (
        <>
        <ul className="space-y-1.5">
          {pagedRanking.map((item, idx) => {
            const index = (currentPage - 1) * PAGE_SIZE + idx;
            return (
            <li
              key={item.tecnico_id}
              onClick={() => setOpenId(item.tecnico_id)}
              className="flex items-center justify-between rounded-xl px-3 py-2.5 bg-[#02091a] border border-white/5 hover:bg-slate-800/60 hover:border-amber-500/30 transition-colors cursor-pointer"
              title="Ver detalhes do instalador"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className={`flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-semibold ${
                  index === 0 ? "bg-amber-500/20 text-amber-400" :
                  index === 1 ? "bg-cyan-500/20 text-cyan-400" :
                  index === 2 ? "bg-teal-500/20 text-teal-400" :
                  "bg-[#041026] text-slate-400"
                }`}>
                  {index + 1}
                </span>
                <div className="flex flex-col min-w-0">
                  <span className="text-sm font-medium text-slate-100 truncate flex items-center gap-1.5">
                    <UserCog className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                    {item.tecnico_name}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {item.active_days} dia{item.active_days !== 1 ? "s" : ""} ativo{item.active_days !== 1 ? "s" : ""} · ⌀ {item.avg_per_day.toFixed(1)}/dia · ⌀ {fmtMin(item.avg_duration_min)}
                  </span>
                </div>
              </div>
              <span className="text-xs font-semibold text-emerald-300 whitespace-nowrap ml-3">
                {item.total} instal.
              </span>
            </li>
            );
          })}
        </ul>
        {totalPages > 1 && (
          <div className="flex items-center justify-between mt-3 pt-3 border-t border-white/5">
            <span className="text-[11px] text-slate-500">
              Página {currentPage} de {totalPages} · {ranking.length} instaladores
            </span>
            <div className="inline-flex rounded-xl border border-white/10 bg-white/[0.03] p-1 gap-1">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={currentPage === 1}
                className="px-2.5 py-1 text-[11px] rounded-lg text-slate-300 hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Anterior
              </button>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
                className="px-2.5 py-1 text-[11px] rounded-lg text-slate-300 hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Próxima
              </button>
            </div>
          </div>
        )}
        </>
      )}

      <Dialog open={!!selected} onOpenChange={(o) => !o && setOpenId(null)}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-3xl max-h-[85vh] overflow-y-auto bg-[#0b1220] border-white/10 text-white p-4 sm:p-6">
          {selected && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <UserCog className="h-5 w-5 text-amber-400" />
                  {selected.tecnico_name}
                </DialogTitle>
                <DialogDescription className="text-slate-400">
                  Período: {from.split("-").reverse().join("/")} até {to.split("-").reverse().join("/")}
                </DialogDescription>
              </DialogHeader>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 mt-4">
                <div className={glassCardClass + " !px-3 !py-3"}>
                  <div className="flex items-center gap-2 mb-1">
                    <Users className="h-3.5 w-3.5 text-cyan-400" />
                    <span className={cardLabelClass + " text-[10px]"}>Instalações</span>
                  </div>
                  <div className="text-2xl font-semibold text-cyan-300">{selected.total}</div>
                </div>
                <div className={glassCardClass + " !px-3 !py-3"}>
                  <div className="flex items-center gap-2 mb-1">
                    <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />
                    <span className={cardLabelClass + " text-[10px]"}>Média/dia</span>
                  </div>
                  <div className="text-2xl font-semibold text-emerald-300">{selected.avg_per_day.toFixed(1)}</div>
                  <p className="text-[10px] text-slate-500 mt-0.5">{selected.active_days} dia(s) ativo(s)</p>
                </div>
                <div className={glassCardClass + " !px-3 !py-3"}>
                  <div className="flex items-center gap-2 mb-1">
                    <Clock className="h-3.5 w-3.5 text-amber-400" />
                    <span className={cardLabelClass + " text-[10px]"}>Tempo médio</span>
                  </div>
                  <div className="text-2xl font-semibold text-amber-300">{fmtMin(selected.avg_duration_min)}</div>
                  <p className="text-[10px] text-slate-500 mt-0.5">por instalação</p>
                </div>
                <div className={glassCardClass + " !px-3 !py-3"}>
                  <div className="flex items-center gap-2 mb-1">
                    <Trophy className="h-3.5 w-3.5 text-fuchsia-400" />
                    <span className={cardLabelClass + " text-[10px]"}>Mensalidade total</span>
                  </div>
                  <div className="text-xl font-semibold text-fuchsia-300">{fmtMoney(selected.total_plan_value)}</div>
                  <p className="text-[10px] text-slate-500 mt-0.5">soma dos planos</p>
                </div>
              </div>

              <div className="mt-5">
                <h3 className="text-sm font-semibold text-slate-200 mb-2">Clientes instalados</h3>
                <div className="overflow-hidden rounded-xl border border-white/10 bg-slate-900/60">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-[11px] uppercase tracking-wider text-slate-400 border-b border-white/10">
                          <th className="px-3 py-2 font-medium">Data</th>
                          <th className="px-3 py-2 font-medium">Cliente</th>
                          <th className="px-3 py-2 font-medium">Plano</th>
                          <th className="px-3 py-2 font-medium text-right">Mensalidade</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selected.clients.map((c) => (
                          <tr key={c.contrato_id || `${c.client_id}-${c.data_ativacao}`} className="border-b border-white/5 last:border-b-0 hover:bg-white/5">
                            <td className="px-3 py-2 text-slate-400 whitespace-nowrap">
                              {c.data_ativacao ? c.data_ativacao.split("-").reverse().join("/") : "—"}
                            </td>
                            <td className="px-3 py-2 text-slate-100">{c.client_name}</td>
                            <td className="px-3 py-2 text-slate-300">{c.plan_name ?? "—"}</td>
                            <td className="px-3 py-2 text-right font-semibold text-emerald-300 whitespace-nowrap">
                              {fmtMoney(c.plan_value)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
