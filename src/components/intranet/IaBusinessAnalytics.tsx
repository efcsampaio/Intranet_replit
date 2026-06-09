import { useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { glassCardClass, sectionTitleClass, cardLabelClass, cardDescClass, secondaryButtonClass, primaryButtonClass, tooltipStyle } from "@/lib/theme";
import { AlertTriangle, TrendingDown, TrendingUp, Sparkles, Target, Lightbulb, RefreshCw, Loader2, Brain } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, CartesianGrid } from "recharts";
import { toast } from "sonner";
import iaLoadingImg from "@/assets/ia-bi-loading.jpg";

interface InsightItem { title: string; detail: string; severity?: "alta" | "media" | "baixa"; }
interface PatternItem { pattern: string; evidence: string; affected_count?: number; }
interface ActionItem { action: string; why: string; priority: "P0" | "P1" | "P2"; }
interface Insights {
  executive_summary: string;
  losing_where: InsightItem[];
  winning_where?: InsightItem[];
  patterns: PatternItem[];
  surprises?: string[];
  actions: ActionItem[];
  risk_score: number;
}
interface Stats {
  totals: { total: number; revenue_lost_monthly: number; avg_ticket: number; avg_tenure_days: number };
  by_motivo: Array<{ label: string; value: number }>;
  by_city: Array<{ label: string; value: number }>;
  by_tenure: Array<{ label: string; value: number }>;
  by_value: Array<{ label: string; value: number }>;
  by_plan: Array<{ label: string; value: number }>;
  by_category: Array<{ label: string; value: number }>;
  by_profile: Array<{ label: string; value: number }>;
  by_month: Array<{ label: string; value: number }>;
}
interface ApiResponse { ok: boolean; window_days: number; stats: Stats; insights: Insights | null; ai_error: string | null; raw_count: number; generated_at: string; }

const PIE_COLORS = ["#22d3ee", "#a78bfa", "#fb7185", "#fbbf24", "#34d399", "#f97316", "#60a5fa", "#f472b6"];
const fmtBRL = (v: number) => `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const PRIO_COLOR: Record<string, string> = {
  P0: "bg-rose-500/20 text-rose-300 border-rose-400/30",
  P1: "bg-amber-500/20 text-amber-300 border-amber-400/30",
  P2: "bg-cyan-500/20 text-cyan-300 border-cyan-400/30",
};
const SEV_COLOR: Record<string, string> = {
  alta: "bg-rose-500/15 text-rose-300 border-rose-400/30",
  media: "bg-amber-500/15 text-amber-300 border-amber-400/30",
  baixa: "bg-emerald-500/15 text-emerald-300 border-emerald-400/30",
};

export default function IaBusinessAnalytics() {
  const [data, setData] = useState<ApiResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [windowDays, setWindowDays] = useState(60);
  const [progress, setProgress] = useState(0);
  const [loadingMsg, setLoadingMsg] = useState("Coletando cancelamentos...");
  const progressTimer = useRef<number | null>(null);

  const startProgress = () => {
    setProgress(3);
    const messages = [
      { at: 0, msg: "Coletando cancelamentos do período..." },
      { at: 15, msg: "Cruzando dados de clientes e cidades..." },
      { at: 35, msg: "Enviando padrões para o Gemini..." },
      { at: 60, msg: "IA analisando similaridades e tendências..." },
      { at: 85, msg: "Montando insights e recomendações..." },
    ];
    setLoadingMsg(messages[0].msg);
    if (progressTimer.current) window.clearInterval(progressTimer.current);
    progressTimer.current = window.setInterval(() => {
      setProgress((p) => {
        const next = p + (p < 60 ? 2 : p < 85 ? 0.8 : 0.25);
        const capped = Math.min(next, 92);
        const msg = [...messages].reverse().find((m) => capped >= m.at);
        if (msg) setLoadingMsg(msg.msg);
        return capped;
      });
    }, 350);
  };

  const stopProgress = () => {
    if (progressTimer.current) {
      window.clearInterval(progressTimer.current);
      progressTimer.current = null;
    }
    setProgress(100);
  };

  const load = async (days: number) => {
    setLoading(true);
    setError(null);
    startProgress();
    try {
      const { data: res, error: err } = await supabase.functions.invoke("ia-analytics-insights", {
        body: { days_back: days },
      });
      if (err) throw err;
      if (!res?.ok) throw new Error(res?.error || "Falha na análise");
      setData(res as ApiResponse);
      if (res.ai_error) toast.warning("IA parcial", { description: res.ai_error });
    } catch (e: any) {
      setError(e?.message || "Erro desconhecido");
      toast.error("Falha ao gerar análise", { description: e?.message });
    } finally {
      stopProgress();
      setLoading(false);
    }
  };

  useEffect(() => { load(windowDays); /* eslint-disable-next-line */ }, []);
  useEffect(() => () => { if (progressTimer.current) window.clearInterval(progressTimer.current); }, []);

  return (
    <div className="space-y-5">
      {/* Header / controls */}
      <div className={glassCardClass}>
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/10">
              <Brain className="h-4 w-4 text-violet-300" />
            </div>
            <div>
              <span className={sectionTitleClass}>Análise de BI — Gemini</span>
              <p className="text-[11px] text-slate-400">Padrões em cancelamentos, perdas, similaridades entre clientes</p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {[30, 60, 90, 180].map((d) => (
              <button
                key={d}
                onClick={() => { setWindowDays(d); load(d); }}
                disabled={loading}
                className={`px-3 py-1.5 text-xs rounded-lg border transition ${
                  windowDays === d ? "bg-violet-500/20 border-violet-400/40 text-violet-200" : "bg-white/5 border-white/10 text-slate-300 hover:border-violet-400/30"
                }`}
              >
                {d}d
              </button>
            ))}
            <button onClick={() => load(windowDays)} disabled={loading} className={`${primaryButtonClass} !py-1.5 !px-3 !text-xs flex items-center gap-1.5`}>
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Atualizar
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className={`${glassCardClass} border-rose-400/30`}>
          <p className="text-rose-300 text-sm">⚠️ {error}</p>
        </div>
      )}

      {loading && !data && (
        <div className={`${glassCardClass} overflow-hidden !p-0`}>
          <div className="relative">
            <img
              src={iaLoadingImg}
              alt="IA analisando dados"
              width={1024}
              height={768}
              className="w-full h-56 md:h-72 object-cover opacity-80"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#02060f] via-[#02060f]/40 to-transparent" />
            <div className="absolute inset-0 flex flex-col items-center justify-end p-5 gap-3">
              <div className="flex items-center gap-2 text-violet-200 text-sm font-medium">
                <Sparkles className="h-4 w-4 animate-pulse" />
                Tefinho está pensando...
              </div>
              <div className="text-xs text-slate-300 text-center">{loadingMsg}</div>
            </div>
          </div>
          <div className="p-5 space-y-2">
            <div className="h-2 w-full rounded-full bg-white/5 overflow-hidden border border-white/10">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 via-violet-400 to-fuchsia-400 transition-all duration-300 shadow-[0_0_12px_rgba(167,139,250,0.6)]"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="flex justify-between text-[11px] text-slate-400">
              <span>Analisando padrões com Gemini</span>
              <span>{Math.round(progress)}%</span>
            </div>
          </div>
        </div>
      )}

      {data && (
        <>
          {/* KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Kpi label="Cancelamentos" value={data.stats.totals.total.toString()} sub={`Últimos ${data.window_days}d`} color="rose" icon={<TrendingDown className="h-4 w-4" />} />
            <Kpi label="Receita mensal perdida" value={fmtBRL(data.stats.totals.revenue_lost_monthly)} sub={`Ticket médio ${fmtBRL(data.stats.totals.avg_ticket)}`} color="amber" icon={<TrendingDown className="h-4 w-4" />} />
            <Kpi label="Tenure médio" value={`${data.stats.totals.avg_tenure_days}d`} sub={`${(data.stats.totals.avg_tenure_days / 30).toFixed(1)} meses`} color="cyan" icon={<Target className="h-4 w-4" />} />
            <Kpi
              label="Risk Score (IA)"
              value={data.insights ? `${data.insights.risk_score}/100` : "—"}
              sub={data.insights ? (data.insights.risk_score >= 70 ? "Risco alto" : data.insights.risk_score >= 40 ? "Atenção" : "Estável") : "Sem IA"}
              color={data.insights && data.insights.risk_score >= 70 ? "rose" : data.insights && data.insights.risk_score >= 40 ? "amber" : "emerald"}
              icon={<AlertTriangle className="h-4 w-4" />}
            />
          </div>

          {/* Executive summary */}
          {data.insights && (
            <div className={`${glassCardClass} border-violet-400/20`}>
              <div className="flex items-center gap-2 mb-2">
                <Sparkles className="h-4 w-4 text-violet-300" />
                <span className={cardLabelClass}>Resumo executivo</span>
              </div>
              <p className="text-slate-200 text-sm leading-relaxed">{data.insights.executive_summary}</p>
            </div>
          )}

          {/* Losing / Patterns */}
          <div className="grid md:grid-cols-2 gap-4">
            {data.insights && (
              <div className={glassCardClass}>
                <div className="flex items-center gap-2 mb-3">
                  <TrendingDown className="h-4 w-4 text-rose-400" />
                  <span className={cardLabelClass}>Onde estamos perdendo</span>
                </div>
                <ul className="space-y-3">
                  {data.insights.losing_where.map((i, idx) => (
                    <li key={idx} className="rounded-lg bg-white/[0.02] border border-white/5 p-3">
                      <div className="flex items-start justify-between gap-2 mb-1">
                        <h4 className="text-sm font-medium text-slate-100">{i.title}</h4>
                        {i.severity && (
                          <span className={`text-[10px] px-2 py-0.5 rounded-full border uppercase tracking-wider ${SEV_COLOR[i.severity]}`}>{i.severity}</span>
                        )}
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">{i.detail}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {data.insights && data.insights.winning_where && data.insights.winning_where.length > 0 && (
              <div className={glassCardClass}>
                <div className="flex items-center gap-2 mb-3">
                  <TrendingUp className="h-4 w-4 text-emerald-400" />
                  <span className={cardLabelClass}>Onde estamos ganhando</span>
                </div>
                <ul className="space-y-3">
                  {data.insights.winning_where.map((i, idx) => (
                    <li key={idx} className="rounded-lg bg-white/[0.02] border border-white/5 p-3">
                      <h4 className="text-sm font-medium text-slate-100 mb-1">{i.title}</h4>
                      <p className="text-xs text-slate-400 leading-relaxed">{i.detail}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Patterns */}
          {data.insights && data.insights.patterns.length > 0 && (
            <div className={glassCardClass}>
              <div className="flex items-center gap-2 mb-3">
                <Target className="h-4 w-4 text-cyan-400" />
                <span className={cardLabelClass}>Padrões e similaridades</span>
              </div>
              <div className="grid md:grid-cols-2 gap-3">
                {data.insights.patterns.map((p, i) => (
                  <div key={i} className="rounded-lg bg-cyan-500/5 border border-cyan-400/20 p-3">
                    <div className="flex items-start justify-between gap-2 mb-1">
                      <h4 className="text-sm font-medium text-cyan-100">{p.pattern}</h4>
                      {p.affected_count != null && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-200 border border-cyan-400/30 shrink-0">
                          {p.affected_count} clientes
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{p.evidence}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Surprises */}
          {data.insights && data.insights.surprises && data.insights.surprises.length > 0 && (
            <div className={`${glassCardClass} border-amber-400/20 bg-amber-500/[0.03]`}>
              <div className="flex items-center gap-2 mb-3">
                <Lightbulb className="h-4 w-4 text-amber-300" />
                <span className={cardLabelClass}>Achados surpreendentes</span>
              </div>
              <ul className="space-y-2">
                {data.insights.surprises.map((s, i) => (
                  <li key={i} className="text-sm text-slate-200 flex gap-2">
                    <span className="text-amber-300">✦</span>
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Actions */}
          {data.insights && data.insights.actions.length > 0 && (
            <div className={glassCardClass}>
              <div className="flex items-center gap-2 mb-3">
                <Sparkles className="h-4 w-4 text-violet-300" />
                <span className={cardLabelClass}>Ações recomendadas</span>
              </div>
              <ul className="space-y-2">
                {data.insights.actions.map((a, i) => (
                  <li key={i} className="rounded-lg bg-white/[0.02] border border-white/5 p-3 flex items-start gap-3">
                    <span className={`text-[10px] px-2 py-0.5 rounded-md border font-mono shrink-0 ${PRIO_COLOR[a.priority] || PRIO_COLOR.P2}`}>{a.priority}</span>
                    <div>
                      <p className="text-sm text-slate-100">{a.action}</p>
                      <p className="text-xs text-slate-400 mt-1">{a.why}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Charts grid */}
          <div className="grid md:grid-cols-2 gap-4">
            <ChartCard title="Motivos de cancelamento" subtitle="Top 8">
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={data.stats.by_motivo.slice(0, 8)} layout="vertical" margin={{ left: 8, right: 16 }}>
                  <CartesianGrid stroke="#334155" strokeDasharray="3 3" opacity={0.2} />
                  <XAxis type="number" stroke="#64748b" tick={{ fill: "#94a3b8", fontSize: 11 }} />
                  <YAxis type="category" dataKey="label" stroke="#64748b" tick={{ fill: "#cbd5e1", fontSize: 11 }} width={140} />
                  <Tooltip {...tooltipStyle} />
                  <Bar dataKey="value" fill="#fb7185" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title="Tempo de casa ao cancelar" subtitle="Distribuição">
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={data.stats.by_tenure}>
                  <CartesianGrid stroke="#334155" strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="label" stroke="#64748b" tick={{ fill: "#94a3b8", fontSize: 10 }} />
                  <YAxis stroke="#64748b" tick={{ fill: "#94a3b8", fontSize: 11 }} />
                  <Tooltip {...tooltipStyle} />
                  <Bar dataKey="value" fill="#22d3ee" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title="Cidades mais afetadas" subtitle="Top 10">
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={data.stats.by_city.slice(0, 10)} layout="vertical" margin={{ left: 8, right: 16 }}>
                  <CartesianGrid stroke="#334155" strokeDasharray="3 3" opacity={0.2} />
                  <XAxis type="number" stroke="#64748b" tick={{ fill: "#94a3b8", fontSize: 11 }} />
                  <YAxis type="category" dataKey="label" stroke="#64748b" tick={{ fill: "#cbd5e1", fontSize: 11 }} width={120} />
                  <Tooltip {...tooltipStyle} />
                  <Bar dataKey="value" fill="#a78bfa" radius={[0, 6, 6, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title="Faixa de valor (mensalidade)" subtitle="Quem está saindo">
              <ResponsiveContainer width="100%" height={260}>
                <PieChart>
                  <Pie data={data.stats.by_value} dataKey="value" nameKey="label" cx="50%" cy="50%" outerRadius={90} label={(e) => e.label}>
                    {data.stats.by_value.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                  </Pie>
                  <Tooltip {...tooltipStyle} />
                </PieChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title="Inadimplência vs Ativo" subtitle="Categoria do cancelamento">
              <ResponsiveContainer width="100%" height={220}>
                <PieChart>
                  <Pie data={data.stats.by_category} dataKey="value" nameKey="label" cx="50%" cy="50%" outerRadius={80} label={(e) => `${e.label}: ${e.value}`}>
                    {data.stats.by_category.map((_, i) => <Cell key={i} fill={i === 0 ? "#fb7185" : "#fbbf24"} />)}
                  </Pie>
                  <Tooltip {...tooltipStyle} />
                </PieChart>
              </ResponsiveContainer>
            </ChartCard>

            <ChartCard title="Evolução mensal" subtitle="Cancelamentos por mês">
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={data.stats.by_month}>
                  <CartesianGrid stroke="#334155" strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="label" stroke="#64748b" tick={{ fill: "#94a3b8", fontSize: 11 }} />
                  <YAxis stroke="#64748b" tick={{ fill: "#94a3b8", fontSize: 11 }} />
                  <Tooltip {...tooltipStyle} />
                  <Bar dataKey="value" fill="#34d399" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartCard>
          </div>

          <p className={cardDescClass}>
            Base: {data.raw_count} cancelamentos · janela {data.window_days} dias · gerado {new Date(data.generated_at).toLocaleString("pt-BR")}
          </p>
        </>
      )}
    </div>
  );
}

function Kpi({ label, value, sub, color, icon }: { label: string; value: string; sub?: string; color: "rose" | "amber" | "cyan" | "emerald"; icon: React.ReactNode }) {
  const colorMap = {
    rose: "text-rose-300 bg-rose-500/10",
    amber: "text-amber-300 bg-amber-500/10",
    cyan: "text-cyan-300 bg-cyan-500/10",
    emerald: "text-emerald-300 bg-emerald-500/10",
  } as const;
  return (
    <div className={glassCardClass + " !p-4"}>
      <div className="flex items-center justify-between mb-2">
        <span className="text-[10px] uppercase tracking-wider text-slate-400">{label}</span>
        <div className={`h-7 w-7 rounded-lg flex items-center justify-center ${colorMap[color]}`}>{icon}</div>
      </div>
      <div className="text-xl md:text-2xl font-bold text-slate-100">{value}</div>
      {sub && <div className="text-[11px] text-slate-400 mt-1">{sub}</div>}
    </div>
  );
}

function ChartCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className={glassCardClass}>
      <div className="mb-3">
        <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
        {subtitle && <p className="text-[11px] text-slate-400">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}
