import { useEffect, useMemo, useState } from "react";
import { Activity, Clock, Loader2, Send, TrendingUp, X, Zap } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type BucketKey =
  | "atr_ate_7"
  | "atr_7_10"
  | "bloq_11_20"
  | "bloq_21_30"
  | "bloq_31_60"
  | "bloq_mais_60";

const BUCKETS: { key: BucketKey; label: string; color: string; status: string; min?: number; max?: number }[] = [
  { key: "atr_ate_7",    label: "Atraso 0-6d",    color: "bg-sky-500",     status: "em_atraso",     min: 0,  max: 6  },
  { key: "atr_7_10",     label: "Atraso 7-10d",   color: "bg-amber-500",   status: "em_atraso",     min: 7,  max: 10 },
  { key: "bloq_11_20",   label: "Bloq. 11-20d",   color: "bg-orange-500",  status: "bloqueio_auto", min: 41, max: 50 },
  { key: "bloq_21_30",   label: "Bloq. 21-30d",   color: "bg-rose-500",    status: "bloqueio_auto", min: 51, max: 60 },
  { key: "bloq_31_60",   label: "Bloq. 31-60d",   color: "bg-fuchsia-500", status: "bloqueio_auto", min: 61, max: 90 },
  { key: "bloq_mais_60", label: "Bloq. 60+d",     color: "bg-purple-500",  status: "bloqueio_auto", min: 91 },
];

interface Props {
  open: boolean;
  onClose: () => void;
}

interface Cfg {
  enabled: boolean;
  per_round: Record<string, number>;
  hour_start: number;
  hour_end: number;
  weekdays: number[];
  last_run_at: string | null;
}

function startOfTodayBR(): Date {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric", month: "2-digit", day: "2-digit",
  });
  const ymd = fmt.format(new Date()); // YYYY-MM-DD
  // 00:00 SP é 03:00 UTC
  return new Date(`${ymd}T00:00:00-03:00`);
}

function currentHourSP(): number {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    hour: "numeric", hour12: false,
  });
  return Number(fmt.formatToParts(new Date()).find((p) => p.type === "hour")?.value ?? "0");
}

export default function K2CobDispatchFlowModal({ open, onClose }: Props) {
  const [loading, setLoading] = useState(false);
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [sentToday, setSentToday] = useState<{ bucket_key: string; sent_at: string }[]>([]);
  const [pendentes, setPendentes] = useState<Record<BucketKey, number>>({} as any);
  const [alreadySentEverByBucket, setAlreadySentEverByBucket] = useState<Record<BucketKey, number>>({} as any);

  const load = async () => {
    setLoading(true);
    const today = startOfTodayBR().toISOString();

    const [cfgRes, todayRes, allOutRes] = await Promise.all([
      supabase.from("k2cob_auto_dispatch_config" as any).select("*").limit(1).maybeSingle(),
      supabase
        .from("k2cob_outreach" as any)
        .select("bucket_key, sent_at")
        .gte("sent_at", today)
        .order("sent_at", { ascending: true }),
      supabase
        .from("k2cob_outreach" as any)
        .select("bucket_key, ixc_contract_id"),
    ]);

    setCfg((cfgRes.data as any) ?? null);
    setSentToday((todayRes.data as any) ?? []);

    // contratos já contactados por bucket (qualquer momento) — para subtrair dos pendentes
    const sentEverPerBucket: Record<string, Set<string>> = {};
    for (const r of (allOutRes.data ?? []) as any[]) {
      const b = String(r.bucket_key);
      if (!sentEverPerBucket[b]) sentEverPerBucket[b] = new Set();
      sentEverPerBucket[b].add(String(r.ixc_contract_id));
    }
    const sentCountByBucket: any = {};
    BUCKETS.forEach((b) => { sentCountByBucket[b.key] = sentEverPerBucket[b.key]?.size ?? 0; });
    setAlreadySentEverByBucket(sentCountByBucket);

    // pendentes por bucket = candidatos elegíveis no contratos_alvo (status+dias) menos os já enviados ever
    const pend: any = {};
    await Promise.all(BUCKETS.map(async (b) => {
      let q = supabase
        .from("k2cob_contratos_alvo" as any)
        .select("ixc_contract_id", { count: "exact", head: true })
        .eq("status_label", b.status);
      if (b.min !== undefined) q = q.gte("dias_atraso", b.min);
      if (b.max !== undefined) q = q.lte("dias_atraso", b.max);
      const { count } = await q;
      const elegiveis = count ?? 0;
      const jaContactados = sentEverPerBucket[b.key]?.size ?? 0;
      pend[b.key] = Math.max(0, elegiveis - jaContactados);
    }));
    setPendentes(pend);
    setLoading(false);
  };

  useEffect(() => {
    if (!open) return;
    load();
    const ch = supabase
      .channel("k2cob_dispatch_flow_modal")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "k2cob_outreach" }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const stats = useMemo(() => {
    const perHour = new Map<number, number>();
    const perBucket: Record<string, number> = {};
    for (const r of sentToday) {
      const d = new Date(r.sent_at);
      const hourSP = Number(
        new Intl.DateTimeFormat("en-US", {
          timeZone: "America/Sao_Paulo", hour: "numeric", hour12: false,
        }).formatToParts(d).find((p) => p.type === "hour")?.value ?? "0",
      );
      perHour.set(hourSP, (perHour.get(hourSP) ?? 0) + 1);
      perBucket[r.bucket_key] = (perBucket[r.bucket_key] ?? 0) + 1;
    }
    const totalToday = sentToday.length;
    const hoursActive = perHour.size || 1;
    const avgPerHour = totalToday / hoursActive;
    const peakHour = Array.from(perHour.entries()).sort((a, b) => b[1] - a[1])[0];
    return { perHour, perBucket, totalToday, avgPerHour, peakHour };
  }, [sentToday]);

  const projecao = useMemo(() => {
    if (!cfg) return null;
    const nowH = currentHourSP();
    const rondasRestantes = Math.max(0, (cfg.hour_end - Math.max(nowH, cfg.hour_start)) * 4);
    const planTotalRest: Record<string, number> = {};
    let totalRest = 0;
    BUCKETS.forEach((b) => {
      const cap = Number(cfg.per_round?.[b.key] ?? 0);
      const aindaQueremDisparar = cap * rondasRestantes;
      const pend = pendentes[b.key] ?? 0;
      const projetado = Math.min(aindaQueremDisparar, pend);
      planTotalRest[b.key] = projetado;
      totalRest += projetado;
    });
    return { rondasRestantes, planTotalRest, totalRest, nowH };
  }, [cfg, pendentes]);

  if (!open) return null;

  const startH = cfg?.hour_start ?? 9;
  const endH = cfg?.hour_end ?? 17;
  const hourRange: number[] = [];
  for (let h = startH; h < endH; h++) hourRange.push(h);
  const maxHourCount = Math.max(1, ...Array.from(stats.perHour.values()));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-5xl max-h-[88vh] flex flex-col rounded-2xl border border-cyan-500/20 bg-[#0b1426] shadow-2xl overflow-hidden">
        <header className="flex items-center justify-between gap-4 px-5 py-3 border-b border-white/10 bg-gradient-to-r from-cyan-950/40 to-emerald-950/30">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-cyan-500/15">
              <Activity className="h-4.5 w-4.5 text-cyan-300" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Fluxo de disparos — hoje</h2>
              <p className="text-[11px] text-slate-400">
                Janela {startH}h–{endH}h · TZ America/Sao_Paulo · rodadas a cada 15min
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {cfg?.enabled ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
                <Zap className="h-3 w-3" /> Auto ativo
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-500/40 bg-slate-500/10 px-2.5 py-1 text-[11px] font-medium text-slate-300">
                <Zap className="h-3 w-3" /> Auto pausado
              </span>
            )}
            <button
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 text-slate-400 hover:text-white hover:bg-white/5"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loading ? (
            <div className="flex items-center justify-center py-16 text-slate-400 text-sm gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando fluxo do dia…
            </div>
          ) : (
            <>
              {/* KPIs topo */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <KpiTile
                  icon={<Send className="h-3.5 w-3.5" />}
                  label="Enviadas hoje"
                  value={stats.totalToday.toLocaleString("pt-BR")}
                  tone="emerald"
                />
                <KpiTile
                  icon={<TrendingUp className="h-3.5 w-3.5" />}
                  label="Média / hora ativa"
                  value={stats.avgPerHour.toFixed(1)}
                  tone="cyan"
                />
                <KpiTile
                  icon={<Clock className="h-3.5 w-3.5" />}
                  label="Pico do dia"
                  value={stats.peakHour ? `${String(stats.peakHour[0]).padStart(2,"0")}h · ${stats.peakHour[1]}` : "—"}
                  tone="amber"
                />
                <KpiTile
                  icon={<Zap className="h-3.5 w-3.5" />}
                  label="A disparar ainda hoje"
                  value={(projecao?.totalRest ?? 0).toLocaleString("pt-BR")}
                  hint={projecao ? `${projecao.rondasRestantes} rodadas restantes` : ""}
                  tone="violet"
                />
              </div>

              {/* Timeline por hora */}
              <section className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                <h3 className="text-xs font-semibold text-slate-200 mb-3 flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5 text-cyan-300" /> Disparos por hora (janela do dia)
                </h3>
                <div className="flex items-end gap-1.5 h-32">
                  {hourRange.map((h) => {
                    const count = stats.perHour.get(h) ?? 0;
                    const pct = (count / maxHourCount) * 100;
                    const isPast = h < (projecao?.nowH ?? 0);
                    const isNow = h === (projecao?.nowH ?? -1);
                    return (
                      <div key={h} className="flex-1 flex flex-col items-center gap-1">
                        <div className="text-[10px] text-slate-400 tabular-nums">{count || ""}</div>
                        <div className="w-full flex-1 flex items-end">
                          <div
                            className={`w-full rounded-t transition-all ${
                              isNow ? "bg-cyan-400" : isPast ? "bg-emerald-500/70" : "bg-slate-600/40"
                            }`}
                            style={{ height: `${Math.max(pct, count > 0 ? 6 : 2)}%`, minHeight: 2 }}
                          />
                        </div>
                        <div className={`text-[10px] tabular-nums ${isNow ? "text-cyan-300 font-semibold" : "text-slate-500"}`}>
                          {String(h).padStart(2,"0")}h
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center gap-4 mt-3 text-[10px] text-slate-500">
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded bg-emerald-500/70" /> Horas concluídas</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded bg-cyan-400" /> Hora atual</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded bg-slate-600/40" /> A executar</span>
                </div>
              </section>

              {/* Buckets */}
              <section className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                <h3 className="text-xs font-semibold text-slate-200 mb-3 flex items-center gap-2">
                  <Send className="h-3.5 w-3.5 text-emerald-300" /> Por bucket — hoje, pendentes e projeção restante
                </h3>
                <div className="overflow-x-auto">
                  <table className="min-w-full text-left text-xs">
                    <thead className="text-[10px] uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-2 py-2">Bucket</th>
                        <th className="px-2 py-2 text-right">Cap/rodada</th>
                        <th className="px-2 py-2 text-right">Enviadas hoje</th>
                        <th className="px-2 py-2 text-right">Pendentes na fila</th>
                        <th className="px-2 py-2 text-right">Projeção restante</th>
                        <th className="px-2 py-2">Distribuição</th>
                      </tr>
                    </thead>
                    <tbody>
                      {BUCKETS.map((b) => {
                        const cap = Number(cfg?.per_round?.[b.key] ?? 0);
                        const hoje = stats.perBucket[b.key] ?? 0;
                        const pend = pendentes[b.key] ?? 0;
                        const proj = projecao?.planTotalRest[b.key] ?? 0;
                        const total = Math.max(hoje + pend, 1);
                        const pctSent = (hoje / total) * 100;
                        const pctProj = (proj / total) * 100;
                        return (
                          <tr key={b.key} className="border-t border-white/5">
                            <td className="px-2 py-2">
                              <div className="flex items-center gap-2">
                                <span className={`h-2.5 w-2.5 rounded-full ${b.color}`} />
                                <span className="text-slate-100">{b.label}</span>
                              </div>
                            </td>
                            <td className="px-2 py-2 text-right tabular-nums text-slate-300">{cap}</td>
                            <td className="px-2 py-2 text-right tabular-nums font-semibold text-emerald-300">{hoje}</td>
                            <td className="px-2 py-2 text-right tabular-nums text-slate-300">{pend.toLocaleString("pt-BR")}</td>
                            <td className="px-2 py-2 text-right tabular-nums text-violet-300">{proj.toLocaleString("pt-BR")}</td>
                            <td className="px-2 py-2 min-w-[160px]">
                              <div className="h-2 w-full rounded-full bg-white/5 overflow-hidden flex">
                                <div className="h-full bg-emerald-500" style={{ width: `${pctSent}%` }} />
                                <div className="h-full bg-violet-500/70" style={{ width: `${pctProj}%` }} />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="text-[10px] text-slate-500 mt-3">
                  <strong className="text-slate-400">Pendentes</strong> = contratos elegíveis no bucket que ainda não receberam template nessa faixa.
                  <strong className="text-slate-400"> Projeção restante</strong> = cap por rodada × rodadas restantes do dia, limitado pelos pendentes.
                </p>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function KpiTile({ icon, label, value, hint, tone }: { icon: React.ReactNode; label: string; value: string; hint?: string; tone: "emerald"|"cyan"|"amber"|"violet" }) {
  const tones = {
    emerald: "border-emerald-500/30 bg-emerald-500/5 text-emerald-300",
    cyan:    "border-cyan-500/30 bg-cyan-500/5 text-cyan-300",
    amber:   "border-amber-500/30 bg-amber-500/5 text-amber-300",
    violet:  "border-violet-500/30 bg-violet-500/5 text-violet-300",
  }[tone];
  return (
    <div className={`rounded-xl border p-3 ${tones}`}>
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide opacity-80">
        {icon} {label}
      </div>
      <div className="text-2xl font-semibold text-slate-100 mt-1 tabular-nums">{value}</div>
      {hint && <div className="text-[10px] text-slate-500 mt-0.5">{hint}</div>}
    </div>
  );
}
