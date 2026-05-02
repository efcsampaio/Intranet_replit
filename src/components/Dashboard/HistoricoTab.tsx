import { useMemo, useState } from "react";
import { format, startOfMonth, endOfMonth, subMonths, getDate, getDaysInMonth, isSameMonth } from "date-fns";
import { useQuery } from "@tanstack/react-query";
import { CalendarRange, DollarSign, ShoppingCart, Wrench, Users, TrendingUp, Sparkles, Info, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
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

type PresetKey = "3m" | "6m" | "12m" | "custom";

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
  const months = preset === "3m" ? 3 : preset === "6m" ? 6 : 12;
  const periodos: Periodo[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const ref = subMonths(today, i);
    periodos.push({
      key: format(ref, "yyyy-MM"),
      label: format(ref, "MMM/yy"),
      startDate: format(startOfMonth(ref), "yyyy-MM-dd"),
      endDate: format(endOfMonth(ref), "yyyy-MM-dd"),
      isCurrent: isSameMonth(ref, today),
      diasNoMes: getDaysInMonth(ref),
    });
  }
  return periodos;
}

const fmtMoney = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });


// ============= HOOKS =============

function useHistoricoFinanceiro(periodos: Periodo[]) {
  return useQuery({
    queryKey: ["historico-financeiro", periodos.map((p) => p.key).join(",")],
    enabled: periodos.length > 0,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const results = await Promise.all(
        periodos.map(async (p) => {
          const { data, error } = await supabase.functions.invoke("financeiro-recebimentos", {
            body: { startDate: p.startDate, endDate: p.endDate },
          });
          if (error) throw error;
          return { ...p, totalRecebido: Number(data?.totalRecebido ?? 0) };
        })
      );
      return results;
    },
  });
}

// Modo leve: usa "summary" para evitar exceder CPU do edge function.
// Roda sequencialmente para não disparar muitas instâncias paralelas pesadas.
function useHistoricoComercial(periodos: Periodo[]) {
  return useQuery({
    queryKey: ["historico-comercial-summary", periodos.map((p) => p.key).join(",")],
    enabled: periodos.length > 0,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const results: Array<Periodo & { vendas: number; instalacoes: number }> = [];
      for (const p of periodos) {
        const { data, error } = await supabase.functions.invoke("comercial-dashboard", {
          body: { startDate: p.startDate, endDate: p.endDate, mode: "summary" },
        });
        if (error) throw error;
        results.push({
          ...p,
          vendas: Number(data?.vendasNoPeriodoCount ?? 0),
          instalacoes: Number(data?.instalacoesNoPeriodoCount ?? 0),
        });
      }
      return results;
    },
  });
}

// Hook dedicado para ranking PAP (modo full, mais pesado) — sequencial.
function useHistoricoPap(periodos: Periodo[]) {
  return useQuery({
    queryKey: ["historico-pap", periodos.map((p) => p.key).join(",")],
    enabled: periodos.length > 0,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const results: Array<Periodo & { rankingPap: Array<{ sellerId: string; sellerName: string; totalSales: number }> }> = [];
      for (const p of periodos) {
        const { data, error } = await supabase.functions.invoke("comercial-dashboard", {
          body: {
            startDate: p.startDate,
            endDate: p.endDate,
            rankingStartDate: p.startDate,
            rankingEndDate: p.endDate,
            mode: "full",
          },
        });
        if (error) throw error;
        const rankingPap = Array.isArray(data?.rankingVendedoresPap) ? data.rankingVendedoresPap : [];
        results.push({ ...p, rankingPap });
      }
      return results;
    },
  });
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

function HistoricoFinanceiroCard({ periodos }: { periodos: Periodo[] }) {
  const { data, isLoading } = useHistoricoFinanceiro(periodos);
  const total = useMemo(() => (data ?? []).reduce((s, x) => s + x.totalRecebido, 0), [data]);
  const media = data && data.length > 0 ? total / data.length : 0;

  return (
    <div className={glassCardClass + " animate-fade-in"}>
      <div className="flex items-center justify-between mb-3">
        <span className={cardLabelClass}>Histórico Financeiro</span>
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10">
          <DollarSign className="h-4 w-4 text-emerald-400" />
        </div>
      </div>
      <div className="flex items-baseline gap-4 mb-3 flex-wrap">
        <div>
          <p className="text-[10px] uppercase text-slate-400">Total no período</p>
          <p className="text-2xl md:text-3xl font-bold text-emerald-400 drop-shadow-[0_0_12px_rgba(52,211,153,0.35)]">
            {fmtMoney(total)}
          </p>
        </div>
        <div>
          <p className="text-[10px] uppercase text-slate-400">Média / mês</p>
          <p className="text-lg font-semibold text-slate-200">{fmtMoney(media)}</p>
        </div>
      </div>
      {isLoading ? (
        <p className={cardDescClass}>Carregando histórico…</p>
      ) : (
        <MiniBarChart
          data={(data ?? []).map((d) => ({ label: d.label, value: d.totalRecebido }))}
          format={fmtMoney}
          color="#34d399"
        />
      )}
      <p className={cardDescClass + " mt-3"}>Faturamento bruto recebido por mês.</p>
    </div>
  );
}

function HistoricoComercialCard({ periodos }: { periodos: Periodo[] }) {
  const { data, isLoading } = useHistoricoComercial(periodos);
  const totalVendas = useMemo(() => (data ?? []).reduce((s, x) => s + x.vendas, 0), [data]);
  const totalInst = useMemo(() => (data ?? []).reduce((s, x) => s + x.instalacoes, 0), [data]);

  return (
    <div className={glassCardClass + " animate-fade-in"}>
      <div className="flex items-center justify-between mb-3">
        <span className={cardLabelClass}>Histórico Comercial</span>
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/10">
          <TrendingUp className="h-4 w-4 text-violet-400" />
        </div>
      </div>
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
            <p className="text-[10px] uppercase text-slate-400 mb-1">Vendas por mês</p>
            <MiniBarChart
              data={(data ?? []).map((d) => ({ label: d.label, value: d.vendas }))}
              format={(n) => String(n)}
              color="#a78bfa"
            />
          </div>
          <div>
            <p className="text-[10px] uppercase text-slate-400 mb-1">Instalações por mês</p>
            <MiniBarChart
              data={(data ?? []).map((d) => ({ label: d.label, value: d.instalacoes }))}
              format={(n) => String(n)}
              color="#f472b6"
            />
          </div>
        </div>
      )}
    </div>
  );
}

function HistoricoPapCard({ periodos }: { periodos: Periodo[] }) {
  const { data, isLoading } = useHistoricoPap(periodos);

  // Agrega vendas PAP por vendedor ao longo dos períodos
  const ranking = useMemo(() => {
    const map = new Map<string, { sellerName: string; total: number; perPeriod: Record<string, number> }>();
    for (const p of data ?? []) {
      for (const r of p.rankingPap ?? []) {
        const cur = map.get(r.sellerId) ?? { sellerName: r.sellerName, total: 0, perPeriod: {} };
        cur.total += r.totalSales;
        cur.perPeriod[p.key] = r.totalSales;
        map.set(r.sellerId, cur);
      }
    }
    return Array.from(map.entries())
      .map(([id, v]) => ({ id, ...v }))
      .sort((a, b) => b.total - a.total);
  }, [data]);

  const totalGeral = ranking.reduce((s, r) => s + r.total, 0);

  return (
    <div className={glassCardClass + " animate-fade-in"}>
      <div className="flex items-center justify-between mb-3">
        <span className={cardLabelClass}>Histórico Vendedores PAP</span>
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/10">
          <Users className="h-4 w-4 text-amber-400" />
        </div>
      </div>
      <div className="mb-3">
        <p className="text-[10px] uppercase text-slate-400">Total de vendas PAP</p>
        <p className="text-2xl md:text-3xl font-bold text-amber-400 drop-shadow-[0_0_12px_rgba(251,191,36,0.35)]">
          {totalGeral}
        </p>
      </div>
      {isLoading ? (
        <p className={cardDescClass}>Carregando histórico…</p>
      ) : ranking.length === 0 ? (
        <p className={cardDescClass}>Sem vendas PAP no período.</p>
      ) : (
        <div className="overflow-x-auto -mx-2">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-slate-400 border-b border-white/5">
                <th className="text-left py-1.5 px-2 font-medium">Vendedor</th>
                {(data ?? []).map((p) => (
                  <th key={p.key} className="text-right py-1.5 px-2 font-medium">
                    {p.label}
                  </th>
                ))}
                <th className="text-right py-1.5 px-2 font-semibold text-amber-300">Total</th>
              </tr>
            </thead>
            <tbody>
              {ranking.map((r) => (
                <tr key={r.id} className="border-b border-white/5 last:border-0">
                  <td className="py-1.5 px-2 text-slate-200 capitalize">{r.sellerName.toLowerCase()}</td>
                  {(data ?? []).map((p) => (
                    <td key={p.key} className="text-right py-1.5 px-2 text-slate-300 tabular-nums">
                      {r.perPeriod[p.key] ?? 0}
                    </td>
                  ))}
                  <td className="text-right py-1.5 px-2 font-semibold text-amber-300 tabular-nums">{r.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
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
        <HistoricoComercialCard periodos={periodos} />
      </div>

      <HistoricoPapCard periodos={periodos} />
    </div>
  );
}
