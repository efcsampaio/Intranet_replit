import { useMemo, useState } from "react";
import { format, startOfMonth, endOfMonth, subMonths, getDate, getDaysInMonth, isSameMonth, startOfYear } from "date-fns";
import { useQuery } from "@tanstack/react-query";
import { CalendarRange, DollarSign, ShoppingCart, Wrench, Users, TrendingUp, Sparkles, Info, Loader2, UserMinus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  Cell,
  LabelList,
} from "recharts";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  glassCardClass,
  cardLabelClass,
  cardDescClass,
  sectionTitleClass,
  filterInputClass,
} from "@/lib/theme";

type PresetKey = "3m" | "6m" | "12m" | "ano" | "custom";

interface Periodo {
  key: string;
  label: string;
  startDate: string;
  endDate: string;
  isCurrent?: boolean;
  diasNoMes?: number;
}

function buildPresetPeriodos(preset: PresetKey, customStart: string, customEnd: string): Periodo[] {
  const today = new Date();
  if (preset === "custom") {
    return [{ key: "custom", label: "Período selecionado", startDate: customStart, endDate: customEnd }];
  }

  let monthsToShow: Date[] = [];
  if (preset === "ano") {
    // Janeiro até o mês anterior ao atual (descarta o mês atual)
    const yearStart = startOfYear(today);
    const lastClosedIndex = today.getMonth() - 1; // -1 em janeiro = nenhum mês fechado neste ano
    for (let i = 0; i <= lastClosedIndex; i++) {
      monthsToShow.push(new Date(yearStart.getFullYear(), i, 1));
    }
  } else {
    // Descarta o mês atual: começa pelo mês anterior e volta N meses
    const months = preset === "3m" ? 3 : preset === "6m" ? 6 : 12;
    for (let i = months; i >= 1; i--) {
      monthsToShow.push(subMonths(today, i));
    }
  }

  return monthsToShow.map((ref) => ({
    key: format(ref, "yyyy-MM"),
    label: format(ref, "MMM/yy"),
    startDate: format(startOfMonth(ref), "yyyy-MM-dd"),
    endDate: format(endOfMonth(ref), "yyyy-MM-dd"),
    isCurrent: false,
    diasNoMes: getDaysInMonth(ref),
  }));
}

const fmtMoney = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

const normalizeCondominio = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();

const isCondominioValido = (value: string) => {
  const normalized = normalizeCondominio(value);
  return Boolean(normalized && normalized !== "0" && normalized !== "nao informado" && normalized !== "sem condominio");
};


// ============= HOOKS =============

// Cache persistente em banco (tabela dashboard_historico_cache).
// Para meses fechados, lê do DB; só chama edge function se não houver cache.
// Mês atual é sempre re-buscado e o resultado também é gravado (sobrescreve).
async function loadCachedMonths(kind: string, periodKeys: string[]) {
  if (periodKeys.length === 0) return new Map<string, any>();
  const { data, error } = await supabase
    .from("dashboard_historico_cache")
    .select("period_key, payload")
    .eq("kind", kind)
    .in("period_key", periodKeys);
  if (error) {
    console.warn(`[historico-cache] load ${kind}:`, error.message);
    return new Map<string, any>();
  }
  const map = new Map<string, any>();
  for (const row of data ?? []) map.set(row.period_key, row.payload);
  return map;
}

async function saveCachedMonth(kind: string, p: Periodo, payload: any) {
  const { error } = await supabase
    .from("dashboard_historico_cache")
    .upsert(
      {
        kind,
        period_key: p.key,
        start_date: p.startDate,
        end_date: p.endDate,
        payload,
        refreshed_at: new Date().toISOString(),
      },
      { onConflict: "kind,period_key" }
    );
  if (error) console.warn(`[historico-cache] save ${kind}/${p.key}:`, error.message);
}

function useHistoricoFinanceiro(periodos: Periodo[]) {
  return useQuery({
    queryKey: ["historico-financeiro", periodos.map((p) => p.key).join(",")],
    enabled: periodos.length > 0,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const fechadosKeys = periodos.filter((p) => !p.isCurrent).map((p) => p.key);
      const cacheMap = await loadCachedMonths("financeiro-recebimentos", fechadosKeys);
      const results = await Promise.all(
        periodos.map(async (p) => {
          const cached = !p.isCurrent ? cacheMap.get(p.key) : undefined;
          if (cached) return { ...p, totalRecebido: Number(cached.totalRecebido ?? 0) };
          const { data, error } = await supabase.functions.invoke("financeiro-recebimentos", {
            body: { startDate: p.startDate, endDate: p.endDate },
          });
          if (error) throw error;
          const totalRecebido = Number(data?.totalRecebido ?? 0);
          if (!p.isCurrent) await saveCachedMonth("financeiro-recebimentos", p, { totalRecebido });
          return { ...p, totalRecebido };
        })
      );
      return results;
    },
  });
}

function useHistoricoGastos(periodos: Periodo[]) {
  return useQuery({
    queryKey: ["historico-gastos", periodos.map((p) => p.key).join(",")],
    enabled: periodos.length > 0,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const fechadosKeys = periodos.filter((p) => !p.isCurrent).map((p) => p.key);
      const cacheMap = await loadCachedMonths("financeiro-gastos", fechadosKeys);
      const results = await Promise.all(
        periodos.map(async (p) => {
          const cached = !p.isCurrent ? cacheMap.get(p.key) : undefined;
          if (cached) return { ...p, totalPago: Number(cached.totalPago ?? 0) };
          const { data, error } = await supabase.functions.invoke("financeiro-gastos", {
            body: { startDate: p.startDate, endDate: p.endDate },
          });
          if (error) throw error;
          const totalPago = Number(data?.totalPago ?? 0);
          if (!p.isCurrent) await saveCachedMonth("financeiro-gastos", p, { totalPago });
          return { ...p, totalPago };
        })
      );
      return results;
    },
  });
}

// Modo leve dedicado ao histórico: evita os cálculos do dashboard atual.
// Roda sequencialmente para não disparar muitas instâncias paralelas pesadas.
function useHistoricoComercial(periodos: Periodo[]) {
  return useQuery({
    queryKey: ["historico-comercial-summary", periodos.map((p) => p.key).join(",")],
    enabled: periodos.length > 0,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const fechadosKeys = periodos.filter((p) => !p.isCurrent).map((p) => p.key);
      const cacheMap = await loadCachedMonths("comercial-historico-summary", fechadosKeys);
      const results: Array<Periodo & { vendas: number; instalacoes: number }> = [];
      for (const p of periodos) {
        const cached = !p.isCurrent ? cacheMap.get(p.key) : undefined;
        if (cached) {
          results.push({ ...p, vendas: Number(cached.vendas ?? 0), instalacoes: Number(cached.instalacoes ?? 0) });
          continue;
        }
        const { data, error } = await supabase.functions.invoke("comercial-dashboard", {
          body: {
            startDate: p.startDate,
            endDate: p.endDate,
            rankingStartDate: p.startDate,
            rankingEndDate: p.endDate,
            mode: "historicoSummary",
          },
        });
        if (error) throw error;
        const vendas = Number(data?.vendasNoPeriodoCount ?? 0);
        const instalacoes = Number(data?.instalacoesNoPeriodoCount ?? 0);
        if (!p.isCurrent) await saveCachedMonth("comercial-historico-summary", p, { vendas, instalacoes });
        results.push({ ...p, vendas, instalacoes });
      }
      return results;
    },
  });
}

// Ranking PAP: usa modo dedicado, sem carregar atendimentos/OS do dashboard atual.
interface PapHistoricoResponse {
  ranking: Array<{ sellerId: string; sellerName: string; totalSales: number }>;
  monthlyTotal: Array<{ month: string; total: number }>;
  monthlyBySeller: Array<{
    sellerId: string;
    sellerName: string;
    points: Array<{ month: string; total: number }>;
  }>;
}

function useHistoricoPap(periodos: Periodo[]): {
  data: PapHistoricoResponse | undefined;
  isLoading: boolean;
} {
  const fechados = periodos.filter((p) => !p.isCurrent);
  const start = fechados[0]?.startDate;
  const end = fechados[fechados.length - 1]?.endDate;

  const q = useQuery({
    queryKey: ["historico-pap-range", start, end],
    enabled: !!start && !!end,
    staleTime: 10 * 60 * 1000,
    queryFn: async (): Promise<PapHistoricoResponse> => {
      const { data, error } = await supabase.functions.invoke("comercial-dashboard", {
        body: {
          startDate: start,
          endDate: end,
          rankingStartDate: start,
          rankingEndDate: end,
          mode: "papHistorico",
        },
      });
      if (error) throw error;
      return {
        ranking: Array.isArray(data?.rankingVendedoresPap) ? data.rankingVendedoresPap : [],
        monthlyTotal: Array.isArray(data?.monthlyTotalPap) ? data.monthlyTotalPap : [],
        monthlyBySeller: Array.isArray(data?.monthlyBySeller) ? data.monthlyBySeller : [],
      };
    },
  });
  return { data: q.data, isLoading: q.isLoading };
}

interface CondAgg { condominio: string; contratos: number; totalValor: number }

function useHistoricoCancelamentos(periodos: Periodo[]) {
  return useQuery({
    queryKey: ["historico-cancelamentos-v2", periodos.map((p) => p.key).join(",")],
    enabled: periodos.length > 0,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const fechadosKeys = periodos.filter((p) => !p.isCurrent).map((p) => p.key);
      const cacheMap = await loadCachedMonths("financeiro-cancelamentos", fechadosKeys);
      const results = await Promise.all(
        periodos.map(async (p) => {
          const cached = !p.isCurrent ? cacheMap.get(p.key) : undefined;
          if (cached && Array.isArray(cached.porCondominio)) {
            return {
              ...p,
              count: Number(cached.count ?? 0),
              totalValor: Number(cached.totalValor ?? 0),
              porCondominio: cached.porCondominio as CondAgg[],
            };
          }
          const { data, error } = await supabase.functions.invoke("financeiro-cancelamentos", {
            body: { startDate: p.startDate, endDate: p.endDate },
          });
          if (error) throw error;
          const count = Number(data?.count ?? 0);
          const totalValor = Number(data?.totalValor ?? 0);
          const porCondominio: CondAgg[] = Array.isArray(data?.porCondominio) ? data.porCondominio : [];
          if (!p.isCurrent) await saveCachedMonth("financeiro-cancelamentos", p, { count, totalValor, porCondominio });
          return { ...p, count, totalValor, porCondominio };
        })
      );
      return results;
    },
  });
}

// PeriodoSelector inline (mesmo do filtro principal) usado dentro do card de cancelamentos
function HistoricoCancelamentosCard() {
  const today = new Date();
  const isMobile = useIsMobile();
  const [preset, setPreset] = useState<PresetKey>("3m");
  const [customStart, setCustomStart] = useState(format(startOfMonth(subMonths(today, 2)), "yyyy-MM-dd"));
  const [customEnd, setCustomEnd] = useState(format(endOfMonth(subMonths(today, 1)), "yyyy-MM-dd"));
  const [showCompare, setShowCompare] = useState(false);

  const periodos = useMemo(
    () => buildPresetPeriodos(preset, customStart, customEnd),
    [preset, customStart, customEnd]
  );

  const { data, isLoading } = useHistoricoCancelamentos(periodos);
  const fechados = useMemo(() => (data ?? []).filter((d) => !d.isCurrent), [data]);
  const totalCount = useMemo(() => fechados.reduce((s, x) => s + x.count, 0), [fechados]);
  const totalValor = useMemo(() => fechados.reduce((s, x) => s + x.totalValor, 0), [fechados]);
  const media = fechados.length > 0 ? totalCount / fechados.length : 0;
  const ticketMedio = totalCount > 0 ? totalValor / totalCount : 0;

  // Top 12 condomínios mais cancelados (somatório do período selecionado)
  const topCondominios = useMemo(() => {
    const map = new Map<string, { contratos: number; totalValor: number }>();
    for (const p of fechados) {
      for (const c of p.porCondominio ?? []) {
        if (!isCondominioValido(c.condominio)) continue;
        const agg = map.get(c.condominio) ?? { contratos: 0, totalValor: 0 };
        agg.contratos += Number(c.contratos ?? 0);
        agg.totalValor += Number(c.totalValor ?? 0);
        map.set(c.condominio, agg);
      }
    }
    return Array.from(map.entries())
      .map(([condominio, v]) => ({ condominio, ...v }))
      .sort((a, b) => b.contratos - a.contratos || b.totalValor - a.totalValor)
      .slice(0, 12);
  }, [fechados]);

  // Comparativo: entradas (instalações) nos mesmos condomínios no mesmo período
  const periodoStart = fechados[0]?.startDate;
  const periodoEnd = fechados[fechados.length - 1]?.endDate;
  const targetCondominios = topCondominios.map((c) => c.condominio);

  const { data: comparativoData, isLoading: loadingComparativo } = useQuery({
    queryKey: ["cancelamentos-comparativo-condominios-v3", periodoStart, periodoEnd, targetCondominios.join("|")],
    enabled: showCompare && !!periodoStart && !!periodoEnd && targetCondominios.length > 0,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("comercial-dashboard", {
        body: {
          startDate: periodoStart,
          endDate: periodoEnd,
          rankingStartDate: periodoStart,
          rankingEndDate: periodoEnd,
          mode: "comparativoCondominios",
          targetCondominios,
        },
      });
      if (error) throw error;
      const list = Array.isArray(data?.instaladasAguardandoPorCondominio)
        ? (data.instaladasAguardandoPorCondominio as Array<{ nome: string; qtd: number }>)
        : [];
      const map = new Map<string, number>();
      for (const it of list) map.set(normalizeCondominio(it.nome), Number(it.qtd ?? 0));
      return map;
    },
  });

  return (
    <div className={glassCardClass + " animate-fade-in"}>
      <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
        <span className={cardLabelClass}>Histórico de Cancelamentos</span>
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-500/10">
          <UserMinus className="h-4 w-4 text-orange-400" />
        </div>
      </div>
      <div className="mb-3">
        <PeriodoSelector
          preset={preset}
          setPreset={setPreset}
          customStart={customStart}
          setCustomStart={setCustomStart}
          customEnd={customEnd}
          setCustomEnd={setCustomEnd}
        />
      </div>
      <div className="flex items-baseline gap-4 mb-3 flex-wrap">
        <div>
          <p className="text-[10px] uppercase text-slate-400">Total cancelamentos</p>
          <p className="text-2xl md:text-3xl font-bold text-orange-400 drop-shadow-[0_0_12px_rgba(251,146,60,0.35)]">
            {totalCount}
          </p>
        </div>
        <div>
          <p className="text-[10px] uppercase text-slate-400">Média / mês</p>
          <p className="text-lg font-semibold text-slate-200">{media.toFixed(1)}</p>
        </div>
        <div>
          <p className="text-[10px] uppercase text-slate-400">Valor cancelado</p>
          <p className="text-lg font-semibold text-rose-300">{fmtMoney(totalValor)}</p>
        </div>
        <div>
          <p className="text-[10px] uppercase text-slate-400">Ticket médio</p>
          <p className="text-lg font-semibold text-amber-300">{fmtMoney(ticketMedio)}</p>
        </div>
      </div>
      {isLoading ? (
        <p className={cardDescClass}>Carregando histórico…</p>
      ) : fechados.length === 0 ? (
        <p className={cardDescClass}>Nenhum mês fechado no período selecionado.</p>
      ) : (
        <MiniBarChart
          data={fechados.map((d) => ({ label: d.label, value: d.count }))}
          format={(n) => String(n)}
          color="#fb923c"
        />
      )}

      {topCondominios.length > 0 && (() => {
        const truncate = (value: string, max: number) =>
          value.length > max ? `${value.slice(0, max - 1)}…` : value;
        const chartData = topCondominios.map((item, index) => {
          const entradas = comparativoData?.get(normalizeCondominio(item.condominio)) ?? 0;
          return {
            ...item,
            entradas,
            saldo: entradas - item.contratos,
            rank: index + 1,
            rankLabel: `${index + 1}`,
            ticketMedio: item.contratos > 0 ? item.totalValor / item.contratos : 0,
          };
        });
        const totalTopCancelamentos = chartData.reduce((t, i) => t + i.contratos, 0);
        const chartHeight = Math.max(isMobile ? 360 : 320, chartData.length * (isMobile ? 38 : 34));
        const yAxisWidth = isMobile ? 28 : 170;
        const yAxisMaxChars = isMobile ? 14 : 26;

        const ChartTooltip = ({ active, payload }: any) => {
          if (!active || !payload?.length) return null;
          const item = payload[0]?.payload;
          if (!item) return null;
          return (
            <div className="min-w-52 rounded-lg border border-white/10 bg-slate-950/95 p-3 text-sm text-slate-200 shadow-2xl backdrop-blur">
              <p className="mb-2 max-w-64 truncate font-semibold text-white">{item.condominio}</p>
              <div className="space-y-1.5">
                {payload.map((entry: any) => (
                  <div key={entry.name} className="flex items-center justify-between gap-4">
                    <span className="text-slate-400">{entry.name}</span>
                    <span className="font-bold text-slate-100">
                      {entry.name === "Saldo da base" && entry.value > 0 ? "+" : ""}
                      {Number(entry.value ?? 0).toLocaleString("pt-BR")} contratos
                    </span>
                  </div>
                ))}
                <div className="mt-2 border-t border-white/10 pt-2">
                  <div className="flex items-center justify-between gap-4">
                    <span className="text-cyan-200">Ticket médio cancelado</span>
                    <span className="font-bold text-cyan-300">{fmtMoney(Number(item.ticketMedio ?? 0))}</span>
                  </div>
                </div>
              </div>
            </div>
          );
        };

        return (
          <div className="mt-4 pt-4 border-t border-white/5">
            <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wider text-white">Top condomínios</h3>
                <span className="text-xs text-slate-400">por quantidade de cancelamentos</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="rounded-md border border-orange-500/20 bg-orange-500/10 px-2.5 py-1 text-xs font-semibold text-orange-200">
                  Top {chartData.length}: {totalTopCancelamentos.toLocaleString("pt-BR")} cancelamentos
                </div>
                <button
                  type="button"
                  onClick={() => setShowCompare((v) => !v)}
                  className={`h-8 px-3 text-xs rounded-md border transition-all ${
                    showCompare
                      ? "border-cyan-500/40 bg-cyan-500/20 text-cyan-200"
                      : "border-cyan-500/30 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20"
                  }`}
                >
                  {loadingComparativo && showCompare ? "Carregando…" : "Comparativo"}
                </button>
              </div>
            </div>
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2 text-xs text-slate-300">
              <span className="font-semibold text-slate-200">Legenda:</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-orange-400" /> Cancelamentos
              </span>
              {showCompare && (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-cyan-400" /> Entradas
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" /> Saldo positivo
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-rose-400" /> Saldo negativo
                  </span>
                </>
              )}
            </div>
            <div className="w-full overflow-hidden" style={{ height: chartHeight }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartData}
                  layout="vertical"
                  margin={{ left: 0, right: isMobile ? 38 : 48, top: 8, bottom: 8 }}
                  barCategoryGap={isMobile ? 10 : 8}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis type="number" stroke="#94a3b8" fontSize={isMobile ? 10 : 11} allowDecimals={false} />
                  <YAxis
                    type="category"
                    dataKey={isMobile ? "rankLabel" : "condominio"}
                    width={yAxisWidth}
                    stroke="#94a3b8"
                    fontSize={isMobile ? 11 : 10}
                    interval={0}
                    tickLine={false}
                    tickFormatter={(value) => (isMobile ? String(value) : truncate(String(value), yAxisMaxChars))}
                  />
                  <Tooltip cursor={{ fill: "rgba(255,255,255,0.04)" }} content={<ChartTooltip />} />
                  <Bar dataKey="contratos" name="Cancelamentos" fill="#fb923c" radius={[0, 6, 6, 0]}>
                    <LabelList
                      dataKey="contratos"
                      position="right"
                      formatter={(v: number) => v.toLocaleString("pt-BR")}
                      style={{ fill: "#e2e8f0", fontSize: 11, fontWeight: 700 }}
                    />
                  </Bar>
                  {showCompare && (
                    <>
                      <Bar dataKey="entradas" name="Entradas" fill="#22d3ee" radius={[0, 6, 6, 0]}>
                        <LabelList
                          dataKey="entradas"
                          position="right"
                          formatter={(v: number) => v.toLocaleString("pt-BR")}
                          style={{ fill: "#e2e8f0", fontSize: 11, fontWeight: 700 }}
                        />
                      </Bar>
                      <Bar dataKey="saldo" name="Saldo da base" fill="#34d399" radius={[0, 6, 6, 0]}>
                        {chartData.map((item) => (
                          <Cell key={`saldo-${item.rank}-${item.condominio}`} fill={item.saldo >= 0 ? "#34d399" : "#fb7185"} />
                        ))}
                        <LabelList
                          dataKey="saldo"
                          position="right"
                          formatter={(v: number) => (v > 0 ? `+${v.toLocaleString("pt-BR")}` : v.toLocaleString("pt-BR"))}
                          style={{ fill: "#e2e8f0", fontSize: 11, fontWeight: 700 }}
                        />
                      </Bar>
                    </>
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
            {isMobile && chartData.length > 0 && (
              <div className="mt-3 grid grid-cols-1 gap-1.5 text-[11px] text-slate-400">
                {chartData.map((item) => (
                  <div key={`${item.rank}-${item.condominio}`} className="flex min-w-0 items-start gap-2">
                    <span className="shrink-0 font-bold text-orange-400">{item.rank}.</span>
                    <span className="min-w-0 break-words leading-snug">{item.condominio}</span>
                  </div>
                ))}
              </div>
            )}
            {showCompare && (
              <p className={cardDescClass + " mt-2"}>
                Entradas = novas instalações nos mesmos condomínios no período selecionado.
              </p>
            )}
          </div>
        );
      })()}

      <p className={cardDescClass + " mt-3"}>
        Cancelamentos elegíveis por mês (IXC). O mês atual não é considerado — somente meses fechados.
      </p>
    </div>
  );
}

function HistoricoGastosCard({ periodos }: { periodos: Periodo[] }) {
  const { data, isLoading } = useHistoricoGastos(periodos);
  const fechados = useMemo(() => (data ?? []).filter((d) => !d.isCurrent), [data]);
  const total = useMemo(() => fechados.reduce((s, x) => s + x.totalPago, 0), [fechados]);
  const media = fechados.length > 0 ? total / fechados.length : 0;
  const mesAtual = (data ?? []).find((d) => d.isCurrent);

  return (
    <div className={glassCardClass + " animate-fade-in"}>
      <div className="flex items-center justify-between mb-3">
        <span className={cardLabelClass}>Histórico de Gastos</span>
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-500/10">
          <DollarSign className="h-4 w-4 text-rose-400" />
        </div>
      </div>
      <div className="flex items-baseline gap-4 mb-3 flex-wrap">
        <div>
          <p className="text-[10px] uppercase text-slate-400">Total (meses fechados)</p>
          <p className="text-2xl md:text-3xl font-bold text-rose-400 drop-shadow-[0_0_12px_rgba(251,113,133,0.35)]">
            {fmtMoney(total)}
          </p>
        </div>
        <div>
          <p className="text-[10px] uppercase text-slate-400">Média / mês</p>
          <p className="text-lg font-semibold text-slate-200">{fmtMoney(media)}</p>
        </div>
        {mesAtual && (
          <div>
            <p className="text-[10px] uppercase text-slate-400">Mês atual</p>
            <div className="flex items-center gap-2">
              <p className="text-lg font-semibold text-rose-300">{fmtMoney(mesAtual.totalPago)}</p>
              <span className="text-[9px] uppercase tracking-wide px-1.5 py-0.5 rounded-md bg-rose-500/10 border border-rose-500/20 text-rose-300/90">
                parcial
              </span>
            </div>
          </div>
        )}
      </div>
      {isLoading ? (
        <p className={cardDescClass}>Carregando histórico…</p>
      ) : (
        <MiniBarChart
          data={fechados.map((d) => ({ label: d.label, value: d.totalPago }))}
          format={fmtMoney}
          color="#fb7185"
        />
      )}
      <p className={cardDescClass + " mt-3"}>
        Total de contas pagas (Contas a Pagar) por mês. O mês atual aparece apenas como parcial,
        com os pagamentos já efetuados até hoje.
      </p>
    </div>
  );
}

// ============= UI =============

function PeriodoSelector({
  preset,
  setPreset,
  customStart,
  setCustomStart,
  customEnd,
  setCustomEnd,
}: {
  preset: PresetKey;
  setPreset: (p: PresetKey) => void;
  customStart: string;
  setCustomStart: (v: string) => void;
  customEnd: string;
  setCustomEnd: (v: string) => void;
}) {
  const presets: Array<{ key: PresetKey; label: string }> = [
    { key: "3m", label: "3 meses" },
    { key: "6m", label: "6 meses" },
    { key: "12m", label: "12 meses" },
    { key: "ano", label: "No Ano" },
    { key: "custom", label: "Personalizado" },
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex rounded-xl border border-white/10 bg-white/[0.03] p-1">
        {presets.map((p) => (
          <button
            key={p.key}
            onClick={() => setPreset(p.key)}
            className={`px-3 py-1.5 text-xs rounded-lg transition-all ${
              preset === p.key
                ? "bg-cyan-500/20 text-cyan-300 shadow-[0_0_10px_rgba(34,211,238,0.2)]"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {p.label}
          </button>
        ))}
      </div>
      {preset === "custom" && (
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={customStart}
            onChange={(e) => setCustomStart(e.target.value)}
            className={filterInputClass + " py-1.5 text-xs"}
          />
          <span className="text-slate-500 text-xs">até</span>
          <input
            type="date"
            value={customEnd}
            onChange={(e) => setCustomEnd(e.target.value)}
            className={filterInputClass + " py-1.5 text-xs"}
          />
        </div>
      )}
    </div>
  );
}

function MiniBarChart({
  data,
  format: fmt,
  color,
}: {
  data: Array<{ label: string; value: number }>;
  format: (n: number) => string;
  color: string;
}) {
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div className="space-y-1.5">
      {data.map((d) => (
        <div key={d.label} className="flex items-center gap-2">
          <span className="w-14 shrink-0 text-[10px] uppercase tracking-wide text-slate-400">{d.label}</span>
          <div className="relative flex-1 h-5 rounded-md bg-white/5 overflow-hidden">
            <div
              className="absolute inset-y-0 left-0 rounded-md transition-all"
              style={{ width: `${(d.value / max) * 100}%`, backgroundColor: color, opacity: 0.85 }}
            />
            <div className="absolute inset-0 flex items-center justify-end pr-2">
              <span className="text-[11px] font-semibold text-slate-100">{fmt(d.value)}</span>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

interface ProjecaoIA {
  projecao: number;
  minimo?: number;
  maximo?: number;
  confianca?: string;
  explicacao?: string;
}

// Projeção da IA: SEMPRE usa uma base fixa (independente do filtro de período do card),
// olhando para os últimos 6 meses fechados + mês atual + ancoragem "mês passado até o mesmo dia".
// Isso garante que o número não muda quando o usuário troca o filtro do histórico.
function useProjecaoFinanceiraFixa() {
  const today = new Date();
  const todayKey = format(today, "yyyy-MM-dd");

  const periodosFixos = useMemo<Periodo[]>(() => {
    const arr: Periodo[] = [];
    for (let i = 6; i >= 1; i--) {
      const ref = subMonths(today, i);
      arr.push({
        key: format(ref, "yyyy-MM"),
        label: format(ref, "MMM/yy"),
        startDate: format(startOfMonth(ref), "yyyy-MM-dd"),
        endDate: format(endOfMonth(ref), "yyyy-MM-dd"),
        diasNoMes: getDaysInMonth(ref),
      });
    }
    arr.push({
      key: format(today, "yyyy-MM"),
      label: format(today, "MMM/yy"),
      startDate: format(startOfMonth(today), "yyyy-MM-dd"),
      endDate: format(endOfMonth(today), "yyyy-MM-dd"),
      isCurrent: true,
      diasNoMes: getDaysInMonth(today),
    });
    return arr;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [todayKey]);

  return useQuery({
    queryKey: ["projecao-financeira-fixa", todayKey],
    staleTime: 30 * 60 * 1000,
    queryFn: async (): Promise<ProjecaoIA> => {
      const fechados = periodosFixos.filter((p) => !p.isCurrent);
      const atual = periodosFixos.find((p) => p.isCurrent)!;

      // 1) Totais dos meses fechados (cache em DB)
      const cacheMap = await loadCachedMonths(
        "financeiro-recebimentos",
        fechados.map((p) => p.key),
      );
      const historico = await Promise.all(
        fechados.map(async (p) => {
          const cached = cacheMap.get(p.key);
          if (cached) return { ...p, totalRecebido: Number(cached.totalRecebido ?? 0) };
          const { data, error } = await supabase.functions.invoke("financeiro-recebimentos", {
            body: { startDate: p.startDate, endDate: p.endDate },
          });
          if (error) throw error;
          const totalRecebido = Number(data?.totalRecebido ?? 0);
          await saveCachedMonth("financeiro-recebimentos", p, { totalRecebido });
          return { ...p, totalRecebido };
        }),
      );

      // 2) Mês atual: recebido até hoje
      const { data: atualResp, error: e1 } = await supabase.functions.invoke(
        "financeiro-recebimentos",
        { body: { startDate: atual.startDate, endDate: atual.endDate } },
      );
      if (e1) throw e1;
      const recebidoAteAgora = Number(atualResp?.totalRecebido ?? 0);

      // 3) Mês passado: recebido até o mesmo dia do mês (âncora de ritmo)
      const diaAtual = getDate(today);
      const prev = subMonths(today, 1);
      const prevDiasNoMes = getDaysInMonth(prev);
      const diaAnchor = Math.min(diaAtual, prevDiasNoMes);
      const prevStart = format(startOfMonth(prev), "yyyy-MM-dd");
      const prevAnchorEnd = format(
        new Date(prev.getFullYear(), prev.getMonth(), diaAnchor),
        "yyyy-MM-dd",
      );
      const lsKey = `proj-anchor:${format(prev, "yyyy-MM")}:d${diaAnchor}`;
      let mesPassadoAteMesmoDia: number | null = null;
      try {
        const ls = localStorage.getItem(lsKey);
        if (ls) mesPassadoAteMesmoDia = Number(ls);
      } catch {
        /* noop */
      }
      if (mesPassadoAteMesmoDia === null) {
        const { data: prevResp } = await supabase.functions.invoke("financeiro-recebimentos", {
          body: { startDate: prevStart, endDate: prevAnchorEnd },
        });
        mesPassadoAteMesmoDia = Number(prevResp?.totalRecebido ?? 0);
        try {
          localStorage.setItem(lsKey, String(mesPassadoAteMesmoDia));
        } catch {
          /* noop */
        }
      }

      const mesPassadoTotal = historico[historico.length - 1]?.totalRecebido ?? 0;

      const payload = {
        historico: historico.map((m) => ({
          label: m.label,
          totalRecebido: m.totalRecebido,
          diasNoMes: m.diasNoMes ?? 30,
        })),
        mesAtual: {
          label: atual.label,
          recebidoAteAgora,
          diaAtual,
          diasNoMes: atual.diasNoMes ?? getDaysInMonth(today),
        },
        mesPassado: {
          label: format(prev, "MMM/yy"),
          totalRecebido: mesPassadoTotal,
          recebidoAteMesmoDia: mesPassadoAteMesmoDia ?? 0,
          diaAnchor,
          diasNoMes: prevDiasNoMes,
        },
      };

      const { data: resp, error } = await supabase.functions.invoke("ai-projecao-financeira", {
        body: payload,
      });
      if (error) throw error;
      return resp as ProjecaoIA;
    },
  });
}

function HistoricoFinanceiroCard({ periodos }: { periodos: Periodo[] }) {
  const { data, isLoading } = useHistoricoFinanceiro(periodos);
  const [openProj, setOpenProj] = useState(false);

  // Exclui o mês atual do total/média para não distorcer
  const fechados = useMemo(() => (data ?? []).filter((d) => !d.isCurrent), [data]);
  const total = useMemo(() => fechados.reduce((s, x) => s + x.totalRecebido, 0), [fechados]);
  const media = fechados.length > 0 ? total / fechados.length : 0;

  // Projeção IA é independente do filtro de período do card.
  const projQuery = useProjecaoFinanceiraFixa();
  const proj = projQuery.data;

  return (
    <div className={glassCardClass + " animate-fade-in"}>
      <div className="flex items-center justify-between mb-3">
        <span className={cardLabelClass}>Histórico de Recebimentos</span>
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10">
          <DollarSign className="h-4 w-4 text-emerald-400" />
        </div>
      </div>
      <div className="flex items-baseline gap-4 mb-3 flex-wrap">
        <div>
          <p className="text-[10px] uppercase text-slate-400">Total (meses fechados)</p>
          <p className="text-2xl md:text-3xl font-bold text-emerald-400 drop-shadow-[0_0_12px_rgba(52,211,153,0.35)]">
            {fmtMoney(total)}
          </p>
        </div>
        <div>
          <p className="text-[10px] uppercase text-slate-400">Média / mês</p>
          <p className="text-lg font-semibold text-slate-200">{fmtMoney(media)}</p>
        </div>
      </div>

      {/* Card de projeção do mês atual */}
      <Dialog open={openProj} onOpenChange={setOpenProj}>
        <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/5 p-3 mb-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 text-cyan-300" />
              <p className="text-[10px] uppercase text-cyan-200/80 tracking-wide">
                Expectativa IA · mês atual
              </p>
            </div>
            <DialogTrigger asChild>
              <button
                className="text-[10px] text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1"
                disabled={!proj}
              >
                <Info className="h-3 w-3" /> como calculou?
              </button>
            </DialogTrigger>
          </div>
          {projQuery.isLoading ? (
            <p className="mt-1 text-xs text-slate-400 inline-flex items-center gap-2">
              <Loader2 className="h-3 w-3 animate-spin" /> Projetando com IA…
            </p>
          ) : projQuery.isError ? (
            <p className="mt-1 text-xs text-rose-300">Não foi possível projetar agora.</p>
          ) : proj ? (
            <div className="mt-1 flex items-baseline gap-3 flex-wrap">
              <p className="text-xl font-bold text-cyan-300 drop-shadow-[0_0_10px_rgba(34,211,238,0.4)]">
                {fmtMoney(proj.projecao)}
              </p>
              {(proj.minimo || proj.maximo) && (
                <p className="text-[10px] text-slate-400">
                  faixa {fmtMoney(proj.minimo ?? 0)} – {fmtMoney(proj.maximo ?? 0)}
                </p>
              )}
              {proj.confianca && (
                <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-white/5 text-slate-300">
                  conf. {proj.confianca}
                </span>
              )}
            </div>
          ) : (
            <p className="mt-1 text-xs text-slate-400">Aguardando dados…</p>
          )}
        </div>

        <DialogContent className="max-w-lg bg-slate-900 border-slate-700 text-slate-100">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-100">
              <Sparkles className="h-4 w-4 text-cyan-400" />
              Como a IA chegou nessa projeção
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              Análise baseada nos meses fechados, ritmo de recebimento e dias do mês atual.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm text-slate-200">
            {proj?.projecao !== undefined && (
              <div className="rounded-lg bg-cyan-500/10 border border-cyan-500/20 p-3">
                <p className="text-[10px] uppercase text-cyan-200/80">Projeção</p>
                <p className="text-2xl font-bold text-cyan-300">{fmtMoney(proj.projecao)}</p>
                {(proj.minimo || proj.maximo) && (
                  <p className="text-xs text-slate-400 mt-1">
                    Faixa estimada: {fmtMoney(proj.minimo ?? 0)} a {fmtMoney(proj.maximo ?? 0)} ·
                    confiança {proj.confianca ?? "—"}
                  </p>
                )}
              </div>
            )}
            <div className="rounded-lg bg-white/[0.03] border border-white/5 p-3 text-xs text-slate-300 leading-relaxed">
              <p className="text-[10px] uppercase tracking-wide text-slate-400 mb-1">Em poucas palavras</p>
              A projeção considera o histórico dos meses anteriores, o quanto você já recebeu até
              o dia de hoje e quantos dias ainda faltam para fechar o mês. A IA também compara o
              ritmo do mês atual com o mesmo dia do mês passado para chegar em uma estimativa
              mais realista.
            </div>
            <p className="whitespace-pre-line text-slate-300 leading-relaxed">
              {proj?.explicacao ?? "Sem explicação disponível."}
            </p>
          </div>
        </DialogContent>
      </Dialog>

      {isLoading ? (
        <p className={cardDescClass}>Carregando histórico…</p>
      ) : (
        <MiniBarChart
          data={fechados.map((d) => ({ label: d.label, value: d.totalRecebido }))}
          format={fmtMoney}
          color="#34d399"
        />
      )}
      <p className={cardDescClass + " mt-3"}>
        Total recebido (Contas a Receber) mês a mês — valores fechados de cada mês inteiro.
        O mês atual aparece como projeção gerada pela IA com base nos meses anteriores e no
        ritmo de recebimento até hoje.
      </p>
    </div>
  );
}

function HistoricoComercialCard({ periodos }: { periodos: Periodo[] }) {
  const { data, isLoading } = useHistoricoComercial(periodos);
  // Exclui mês atual do total para não distorcer a comparação
  const fechados = useMemo(() => (data ?? []).filter((d) => !d.isCurrent), [data]);
  const totalVendas = useMemo(() => fechados.reduce((s, x) => s + x.vendas, 0), [fechados]);
  const totalInst = useMemo(() => fechados.reduce((s, x) => s + x.instalacoes, 0), [fechados]);

  return (
    <div className={glassCardClass + " animate-fade-in"}>
      <div className="flex items-center justify-between mb-1">
        <span className={cardLabelClass}>Histórico Comercial</span>
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/10">
          <TrendingUp className="h-4 w-4 text-violet-400" />
        </div>
      </div>
      <p className="text-[11px] text-slate-400 mb-3">
        Comparativo de <span className="text-violet-300">vendas fechadas</span> x{" "}
        <span className="text-pink-300">instalações concluídas</span>, mês a mês — sem considerar
        o mês atual no total.
      </p>
      <div className="flex items-baseline gap-6 mb-3 flex-wrap">
        <div>
          <p className="text-[10px] uppercase text-slate-400 flex items-center gap-1">
            <ShoppingCart className="h-3 w-3" /> Vendas
          </p>
          <p className="text-2xl md:text-3xl font-bold text-violet-400 drop-shadow-[0_0_12px_rgba(167,139,250,0.35)]">
            {totalVendas}
          </p>
        </div>
        <div>
          <p className="text-[10px] uppercase text-slate-400 flex items-center gap-1">
            <Wrench className="h-3 w-3" /> Instalações
          </p>
          <p className="text-2xl md:text-3xl font-bold text-pink-400 drop-shadow-[0_0_12px_rgba(244,114,182,0.35)]">
            {totalInst}
          </p>
        </div>
      </div>
      {isLoading ? (
        <p className={cardDescClass}>Carregando histórico…</p>
      ) : (
        <div className="space-y-3">
          <div>
            <p className="text-[10px] uppercase text-slate-400 mb-1">Vendas fechadas por mês</p>
            <MiniBarChart
              data={fechados.map((d) => ({ label: d.label, value: d.vendas }))}
              format={(n) => String(n)}
              color="#a78bfa"
            />
          </div>
          <div>
            <p className="text-[10px] uppercase text-slate-400 mb-1">Instalações concluídas por mês</p>
            <MiniBarChart
              data={fechados.map((d) => ({ label: d.label, value: d.instalacoes }))}
              format={(n) => String(n)}
              color="#f472b6"
            />
          </div>
          <p className={cardDescClass + " pt-1"}>
            Use este gráfico para comparar se o volume de instalações está acompanhando o ritmo
            de vendas dos meses anteriores.
          </p>
        </div>
      )}
    </div>
  );
}

// Paleta de linhas para vendedores PAP (segue o padrão de cores do app)
const PAP_LINE_COLORS = [
  "#22d3ee", // cyan
  "#a78bfa", // violet
  "#34d399", // emerald
  "#f472b6", // pink
  "#fbbf24", // amber
  "#60a5fa", // blue
  "#fb7185", // rose
  "#c084fc", // purple
  "#4ade80", // green
  "#f59e0b", // orange
];

// ============= COMPONENTES AUXILIARES DO CARD PAP =============
// Mantidos no mesmo arquivo (a pedido), logo acima do HistoricoPapCard,
// para evitar poluir o componente principal.

interface PapLegendCustomProps {
  /** Vendedores ordenados pelo total de vendas no período (TOP primeiro). */
  sellerKeys: string[];
  hiddenSellers: Set<string>;
  onToggle: (name: string) => void;
  sellerColorMap: Map<string, string>;
  formatName: (n: string) => string;
}

/**
 * Legenda customizada do gráfico de Vendedores PAP.
 * - Marca os 3 primeiros do ranking com badge "TOP 1/2/3".
 * - Permite clicar para ocultar/mostrar a linha do vendedor.
 */
function PapLegendCustom({
  sellerKeys,
  hiddenSellers,
  onToggle,
  sellerColorMap,
  formatName,
}: PapLegendCustomProps) {
  return (
    <div className="mt-2 max-h-24 overflow-y-auto pr-1 flex flex-wrap gap-x-3 gap-y-1.5">
      {sellerKeys.map((name, idx) => {
        const hidden = hiddenSellers.has(name);
        const color = sellerColorMap.get(name) ?? "#94a3b8";
        const topRank = idx < 3 ? idx + 1 : null;
        return (
          <button
            key={name}
            type="button"
            onClick={() => onToggle(name)}
            className={`inline-flex items-center gap-1.5 text-[10px] transition-opacity ${
              hidden ? "opacity-40 line-through" : "opacity-100 hover:opacity-80"
            }`}
            title={hidden ? "Mostrar vendedor" : "Ocultar vendedor"}
          >
            {topRank && (
              <span
                className={`text-[8px] font-bold uppercase tracking-wider px-1 py-px rounded
                  ${topRank === 1 ? "bg-amber-500/20 text-amber-300 border border-amber-400/30" : ""}
                  ${topRank === 2 ? "bg-slate-400/20 text-slate-200 border border-slate-300/20" : ""}
                  ${topRank === 3 ? "bg-orange-500/15 text-orange-300 border border-orange-400/20" : ""}
                `}
              >
                TOP {topRank}
              </span>
            )}
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{ backgroundColor: color }}
            />
            <span className="text-slate-300">{formatName(name)}</span>
          </button>
        );
      })}
    </div>
  );
}

interface PapTooltipCustomProps {
  active?: boolean;
  payload?: Array<{ dataKey: string; value: number; color: string }>;
  label?: string;
  hiddenSellers: Set<string>;
  sellerKeys: string[];
  formatName: (n: string) => string;
}

/**
 * Tooltip customizado do gráfico de evolução de Vendedores PAP.
 * Mostra no máximo 5 vendedores ordenados por valor desc + linha "+N outros".
 * Marca os TOPs do ranking geral do período (não do mês isolado).
 */
function PapTooltipCustom({
  active,
  payload,
  label,
  hiddenSellers,
  sellerKeys,
  formatName,
}: PapTooltipCustomProps) {
  if (!active || !payload || payload.length === 0) return null;
  const visiveis = payload
    .filter((p) => Number(p.value) > 0 && !hiddenSellers.has(p.dataKey))
    .sort((a, b) => Number(b.value) - Number(a.value));
  if (visiveis.length === 0) return null;

  const MAX = 5;
  const principais = visiveis.slice(0, MAX);
  const restantes = visiveis.length - principais.length;
  const rankIndex = (name: string) => sellerKeys.indexOf(name);

  return (
    <div className="rounded-lg border border-white/10 bg-slate-900/95 px-3 py-2 shadow-xl text-xs text-slate-200 min-w-[180px]">
      <p className="text-[11px] font-semibold text-slate-100 mb-1.5">{label}</p>
      <div className="space-y-1">
        {principais.map((it) => {
          const rank = rankIndex(it.dataKey);
          const topLabel = rank >= 0 && rank < 3 ? `TOP ${rank + 1} – ` : "";
          return (
            <div key={it.dataKey} className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="inline-block h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: it.color }}
                />
                <span className="text-slate-300 truncate">
                  {topLabel}
                  {formatName(String(it.dataKey))}
                </span>
              </div>
              <span className="font-semibold text-slate-100">
                {Math.round(Number(it.value))} vendas
              </span>
            </div>
          );
        })}
        {restantes > 0 && (
          <p className="text-[10px] text-slate-500 pt-1 border-t border-white/5">
            + {restantes} {restantes === 1 ? "outro vendedor" : "outros vendedores"}
          </p>
        )}
      </div>
    </div>
  );
}

function HistoricoPapCard({ periodos }: { periodos: Periodo[] }) {
  const { data, isLoading } = useHistoricoPap(periodos);

  // Estado de visibilidade por vendedor (clique na legenda alterna)
  const [hiddenSellers, setHiddenSellers] = useState<Set<string>>(new Set());
  const toggleSeller = (name: string) => {
    setHiddenSellers((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const ordenado = useMemo(
    () => [...(data?.ranking ?? [])].sort((a, b) => b.totalSales - a.totalSales),
    [data]
  );
  const totalGeral = ordenado.reduce((s, r) => s + r.totalSales, 0);

  const fechados = periodos.filter((p) => !p.isCurrent);
  const rangeLabel =
    fechados.length > 0
      ? `${fechados[0].label} → ${fechados[fechados.length - 1].label}`
      : "—";

  // Constrói série mês a mês alinhada aos períodos selecionados (eixo X consistente)
  const monthMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of data?.monthlyTotal ?? []) m.set(p.month, p.total);
    return m;
  }, [data]);

  const teamSeries = useMemo(
    () =>
      fechados.map((p) => ({
        label: p.label,
        month: p.key,
        total: monthMap.get(p.key) ?? 0,
      })),
    [fechados, monthMap]
  );

  // Série combinada por vendedor para o LineChart
  const sellerKeys = useMemo(() => ordenado.map((r) => r.sellerName), [ordenado]);
  const sellerColorMap = useMemo(() => {
    const m = new Map<string, string>();
    sellerKeys.forEach((name, i) => m.set(name, PAP_LINE_COLORS[i % PAP_LINE_COLORS.length]));
    return m;
  }, [sellerKeys]);

  const sellerSeries = useMemo(() => {
    const bySellerMap = new Map<string, Map<string, number>>();
    for (const s of data?.monthlyBySeller ?? []) {
      const m = new Map<string, number>();
      for (const pt of s.points) m.set(pt.month, pt.total);
      bySellerMap.set(s.sellerName, m);
    }
    return fechados.map((p) => {
      const row: Record<string, string | number> = { label: p.label };
      for (const name of sellerKeys) {
        row[name] = bySellerMap.get(name)?.get(p.key) ?? 0;
      }
      return row;
    });
  }, [data, fechados, sellerKeys]);

  const formatName = (name: string) =>
    name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

  // Tooltip do BarChart do time PAP — mostra mês, total e variação vs mês anterior
  const TeamBarTooltip = ({ active, payload, label }: any) => {
    if (!active || !payload || payload.length === 0) return null;
    const total = Number(payload[0]?.value ?? 0);
    const idx = teamSeries.findIndex((d) => d.label === label);
    const anterior = idx > 0 ? Number(teamSeries[idx - 1].total) : null;
    const delta = anterior !== null ? total - anterior : null;
    const pct = anterior && anterior > 0 ? ((total - anterior) / anterior) * 100 : null;
    return (
      <div className="rounded-lg border border-white/10 bg-slate-900/95 px-3 py-2 shadow-xl text-xs text-slate-200 min-w-[160px]">
        <p className="text-[11px] font-semibold text-slate-100 mb-1">{label}</p>
        <p className="text-amber-300 font-semibold">{total} vendas</p>
        {delta !== null && (
          <p
            className={`text-[10px] mt-1 ${
              delta > 0 ? "text-emerald-300" : delta < 0 ? "text-rose-300" : "text-slate-400"
            }`}
          >
            {delta > 0 ? "▲" : delta < 0 ? "▼" : "▬"} {delta > 0 ? "+" : ""}
            {delta} vs mês anterior
            {pct !== null && ` (${pct > 0 ? "+" : ""}${pct.toFixed(1)}%)`}
          </p>
        )}
      </div>
    );
  };

  // Espessura por ranking (TOP 1 mais grosso, TOP 2-3 médios, demais finos)
  const strokeFor = (idx: number) => (idx === 0 ? 2.6 : idx <= 2 ? 2.0 : 1.4);

  return (
    <div className={glassCardClass + " animate-fade-in"}>
      <div className="flex items-center justify-between mb-1">
        <span className={cardLabelClass}>Histórico Vendedores PAP</span>
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/10">
          <Users className="h-4 w-4 text-amber-400" />
        </div>
      </div>
      <p className="text-[11px] text-slate-400 mb-3">
        Evolução mensal das vendas PAP (porta a porta), por equipe e por vendedor.
      </p>
      <div className="mb-4 flex items-baseline gap-3 flex-wrap">
        <div>
          <p className="text-[10px] uppercase text-slate-400">Total PAP no período</p>
          <p className="text-2xl md:text-3xl font-bold text-amber-400 drop-shadow-[0_0_12px_rgba(251,191,36,0.35)]">
            {totalGeral}
          </p>
        </div>
        <span className="text-[10px] text-slate-500">({rangeLabel})</span>
      </div>

      {isLoading ? (
        <p className={cardDescClass}>Carregando ranking PAP…</p>
      ) : ordenado.length === 0 ? (
        <p className={cardDescClass}>Sem vendas PAP no período.</p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Time PAP — total mensal */}
          <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
            <p className="text-[11px] uppercase tracking-wide text-slate-400">Time PAP — total por mês</p>
            <p className="text-[10px] text-slate-500 mb-2">
              Soma de todas as vendas PAP do time em cada mês fechado.
            </p>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={teamSeries} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="label" tick={{ fill: "#94a3b8", fontSize: 10 }} axisLine={{ stroke: "rgba(255,255,255,0.1)" }} tickLine={false} />
                  <YAxis
                    tick={{ fill: "#94a3b8", fontSize: 10 }}
                    axisLine={{ stroke: "rgba(255,255,255,0.1)" }}
                    tickLine={false}
                    allowDecimals={false}
                    label={{
                      value: "Vendas PAP",
                      angle: -90,
                      position: "insideLeft",
                      offset: 16,
                      style: { fill: "#64748b", fontSize: 10 },
                    }}
                  />
                  <Tooltip content={<TeamBarTooltip />} cursor={{ fill: "rgba(251,191,36,0.08)" }} />
                  <Bar dataKey="total" fill="#fbbf24" radius={[4, 4, 0, 0]} name="Vendas PAP" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Vendedores PAP — linhas */}
          <div className="rounded-xl border border-white/5 bg-white/[0.02] p-3">
            <p className="text-[11px] uppercase tracking-wide text-slate-400">Vendedores PAP — evolução</p>
            <p className="text-[10px] text-slate-500 mb-2">
              Uma linha por vendedor. As 3 linhas mais grossas são o TOP 3 do período. Clique no
              nome na legenda para ocultar.
            </p>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={sellerSeries} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: "#94a3b8", fontSize: 10 }}
                    axisLine={{ stroke: "rgba(255,255,255,0.1)" }}
                    tickLine={false}
                    interval="preserveStartEnd"
                    minTickGap={16}
                  />
                  <YAxis
                    tick={{ fill: "#94a3b8", fontSize: 10 }}
                    axisLine={{ stroke: "rgba(255,255,255,0.1)" }}
                    tickLine={false}
                    allowDecimals={false}
                    width={42}
                    label={{
                      value: "Vendas PAP",
                      angle: -90,
                      position: "insideLeft",
                      offset: 12,
                      style: { fill: "#64748b", fontSize: 10 },
                    }}
                  />
                  <Tooltip
                    content={
                      <PapTooltipCustom
                        hiddenSellers={hiddenSellers}
                        sellerKeys={sellerKeys}
                        formatName={formatName}
                      />
                    }
                  />
                  {sellerKeys.map((name, i) => (
                    <Line
                      key={name}
                      type="monotone"
                      dataKey={name}
                      stroke={sellerColorMap.get(name)}
                      strokeWidth={strokeFor(i)}
                      hide={hiddenSellers.has(name)}
                      dot={{ r: 2.5, strokeWidth: 0, fill: sellerColorMap.get(name) }}
                      activeDot={{ r: 5 }}
                      name={formatName(name)}
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <PapLegendCustom
              sellerKeys={sellerKeys}
              hiddenSellers={hiddenSellers}
              onToggle={toggleSeller}
              sellerColorMap={sellerColorMap}
              formatName={formatName}
            />
            <p className={cardDescClass + " mt-2"}>
              Use este gráfico para visualizar a consistência de cada vendedor PAP ao longo dos
              meses e comparar o desempenho do TOP 3 com o restante da equipe.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

// ============= MAIN =============

export default function HistoricoTab() {
  const today = new Date();
  const [preset, setPreset] = useState<PresetKey>("6m");
  const [customStart, setCustomStart] = useState(format(startOfMonth(subMonths(today, 5)), "yyyy-MM-dd"));
  const [customEnd, setCustomEnd] = useState(format(endOfMonth(today), "yyyy-MM-dd"));

  const periodos = useMemo(
    () => buildPresetPeriodos(preset, customStart, customEnd),
    [preset, customStart, customEnd]
  );

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 md:p-5">
        <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
          <h2 className={sectionTitleClass + " flex items-center gap-2"}>
            <CalendarRange className="h-4 w-4 text-cyan-400" />
            Período de comparação
          </h2>
          <PeriodoSelector
            preset={preset}
            setPreset={setPreset}
            customStart={customStart}
            setCustomStart={setCustomStart}
            customEnd={customEnd}
            setCustomEnd={setCustomEnd}
          />
        </div>
        <p className="text-xs text-slate-400">
          Selecione 3, 6 ou 12 meses para ver a evolução mês a mês — ou escolha um período específico.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <HistoricoFinanceiroCard periodos={periodos} />
        <HistoricoGastosCard periodos={periodos} />
      </div>

      <div className="grid grid-cols-1 gap-4">
        <HistoricoComercialCard periodos={periodos} />
      </div>

      <div className="grid grid-cols-1 gap-4">
        <HistoricoCancelamentosCard />
      </div>

      <HistoricoPapCard periodos={periodos} />
    </div>
  );
}
