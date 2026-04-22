import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, BarChart3, TrendingUp, Building2, Maximize2 } from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LabelList,
  Cell,
} from "recharts";
import type { IxcContrato } from "@/hooks/useComercialDashboard";

type IxcContratoComCond = IxcContrato & {
  condominio?: string | null;
  condominio_real?: string | null;
};

interface InstalacoesPeriodoModalProps {
  isOpen: boolean;
  onClose: () => void;
  startDate: string;
  endDate: string;
  instalacoes: IxcContratoComCond[];
  meta?: number;
}

const fmtBr = (iso: string) => {
  const [y, m, d] = iso.substring(0, 10).split("-");
  return `${d}/${m}/${y}`;
};

const todayIso = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

const InstalacoesPeriodoModal = ({
  isOpen,
  onClose,
  startDate,
  endDate,
  instalacoes,
  meta = 0,
}: InstalacoesPeriodoModalProps) => {
  const { porDia, mediaDia, totalDias, diasComInst, totalRealizado, totalProjecao, totalGap } = useMemo(() => {
    // 1) Conta realizado por dia (apenas seg-sáb para média)
    const mapa = new Map<string, number>();
    const start = new Date(`${startDate}T00:00:00`);
    const end = new Date(`${endDate}T00:00:00`);
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const dd = String(d.getDate()).padStart(2, "0");
      mapa.set(`${yyyy}-${mm}-${dd}`, 0);
    }
    for (const c of instalacoes) {
      const dataAtiv = String(c.data_ativacao ?? "").substring(0, 10);
      if (!dataAtiv || dataAtiv === "0000-00-00") continue;
      if (dataAtiv < startDate || dataAtiv > endDate) continue;
      mapa.set(dataAtiv, (mapa.get(dataAtiv) ?? 0) + 1);
    }

    const hoje = todayIso();
    const diasOrdenados = Array.from(mapa.entries()).sort(([a], [b]) => a.localeCompare(b));

    // 2) Calcula média (apenas dias úteis seg-sáb com instalação)
    let totalReal = 0;
    let diasAtivos = 0;
    for (const [iso, qtd] of diasOrdenados) {
      if (iso > hoje) continue;
      totalReal += qtd;
      const dt = new Date(`${iso}T00:00:00`);
      if (qtd > 0 && dt.getDay() !== 0) diasAtivos++;
    }
    const media = diasAtivos > 0 ? totalReal / diasAtivos : 0;

    // 3) Conta dias úteis (seg-sáb) restantes APÓS hoje (futuros) no período
    const diasFuturosUteis: string[] = [];
    for (const [iso] of diasOrdenados) {
      if (iso <= hoje) continue;
      const dt = new Date(`${iso}T00:00:00`);
      if (dt.getDay() === 0) continue;
      diasFuturosUteis.push(iso);
    }

    // 4) Distribui projeção por dia útil futuro (média arredondada). Resto vai pro último.
    const projPorDia = new Map<string, number>();
    let totalProj = 0;
    if (media > 0 && diasFuturosUteis.length > 0) {
      const projecaoTotal = Math.round(media * diasFuturosUteis.length);
      const base = Math.floor(projecaoTotal / diasFuturosUteis.length);
      const resto = projecaoTotal - base * diasFuturosUteis.length;
      diasFuturosUteis.forEach((iso, idx) => {
        const v = base + (idx < resto ? 1 : 0);
        projPorDia.set(iso, v);
        totalProj += v;
      });
    }

    // 5) Calcula gap até a meta e distribui nos últimos dias úteis futuros
    const gapTotal = Math.max(0, meta - (totalReal + totalProj));
    const gapPorDia = new Map<string, number>();
    if (gapTotal > 0 && diasFuturosUteis.length > 0) {
      const base = Math.floor(gapTotal / diasFuturosUteis.length);
      const resto = gapTotal - base * diasFuturosUteis.length;
      // Distribui o resto a partir do FIM (últimos dias)
      diasFuturosUteis.forEach((iso, idx) => {
        const fromEnd = diasFuturosUteis.length - 1 - idx;
        const v = base + (fromEnd < resto ? 1 : 0);
        if (v > 0) gapPorDia.set(iso, v);
      });
    }

    // 6) Monta lista final
    const lista = diasOrdenados.map(([iso, qtd]) => {
      const [, m, d] = iso.split("-");
      const isFuturo = iso > hoje;
      return {
        dia: `${d}/${m}`,
        iso,
        realizado: isFuturo ? 0 : qtd,
        projecao: projPorDia.get(iso) ?? 0,
        gap: gapPorDia.get(iso) ?? 0,
      };
    });

    return {
      porDia: lista,
      mediaDia: media,
      totalDias: lista.length,
      diasComInst: diasAtivos,
      totalRealizado: totalReal,
      totalProjecao: totalProj,
      totalGap: gapTotal,
    };
  }, [instalacoes, startDate, endDate, meta]);

  // Agrupamento por condomínio (apenas instalações realizadas dentro do período)
  // Fonte do nome: campo `condominio` do endereço do cliente (com fallback para `condominio_real`)
  const { topCondominios, allCondominios, semCondCount, totalConsiderado } = useMemo(() => {
    const counts = new Map<string, number>();
    let semCond = 0;
    let total = 0;

    const isInvalid = (v: string) => {
      const t = v.trim();
      if (!t) return true;
      if (t === "0") return true;
      if (t.toLowerCase() === "não informado") return true;
      if (t.toLowerCase() === "nao informado") return true;
      return false;
    };

    for (const c of instalacoes) {
      const dataAtiv = String(c.data_ativacao ?? "").substring(0, 10);
      if (!dataAtiv || dataAtiv === "0000-00-00") continue;
      if (dataAtiv < startDate || dataAtiv > endDate) continue;
      total++;

      const condEndereco = String(c.condominio ?? "").trim();
      const condReal = String(c.condominio_real ?? "").trim();

      let nome: string | null = null;
      if (!isInvalid(condEndereco)) nome = condEndereco;
      else if (!isInvalid(condReal)) nome = condReal;

      if (nome) {
        counts.set(nome, (counts.get(nome) ?? 0) + 1);
      } else {
        semCond++;
      }
    }

    const all = Array.from(counts.entries())
      .map(([nome, qtd]) => ({ nome, qtd }))
      .sort((a, b) => b.qtd - a.qtd);

    return {
      topCondominios: all.slice(0, 8),
      allCondominios: all,
      semCondCount: semCond,
      totalConsiderado: total,
    };
  }, [instalacoes, startDate, endDate]);

  const [showAllCondominios, setShowAllCondominios] = useState(false);
  const openingExpandedChartRef = useRef(false);

  const openAllCondominios = () => {
    openingExpandedChartRef.current = true;
    setShowAllCondominios(true);

    window.setTimeout(() => {
      openingExpandedChartRef.current = false;
    }, 0);
  };

  if (!isOpen) return null;

  const projecaoFinal = totalRealizado + totalProjecao;
  const atinge = meta > 0 && projecaoFinal + totalGap >= meta && totalGap === 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] overflow-y-auto rounded-2xl bg-slate-900/95 border border-white/10 p-6 shadow-2xl animate-fade-in mx-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h3 className="text-lg font-semibold text-slate-100">
              Instalações no período — Volume diário
            </h3>
            <p className="text-sm text-slate-400 mt-1">
              De {fmtBr(startDate)} a {fmtBr(endDate)} — {totalRealizado} instalaç
              {totalRealizado !== 1 ? "ões" : "ão"} realizada{totalRealizado !== 1 ? "s" : ""} em {diasComInst} dia{diasComInst !== 1 ? "s" : ""} úte{diasComInst !== 1 ? "is" : "l"} ({totalDias} dia{totalDias !== 1 ? "s" : ""} no período)
            </p>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/5 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Resumo: média + projeção/gap */}
        <div className="grid gap-3 md:grid-cols-2 mb-6">
          <div className="rounded-xl bg-gradient-to-br from-teal-500/10 to-cyan-500/10 border border-teal-500/20 p-5 flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-500/20">
              <TrendingUp className="h-6 w-6 text-teal-400" />
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Média / dia útil (seg-sáb)
              </p>
              <p className="text-3xl font-bold text-teal-300">
                {mediaDia.toFixed(1).replace(".", ",")}
              </p>
            </div>
          </div>
          {meta > 0 && (
            <div className="rounded-xl bg-slate-800/50 border border-white/5 p-5">
              <p className="text-xs font-medium uppercase tracking-wider text-slate-400 mb-2">
                Meta do período: <span className="text-slate-200 font-semibold">{meta}</span>
              </p>
              <div className="flex items-center gap-3 flex-wrap text-[12px]">
                <span className="text-slate-400">
                  Realizado: <span className="font-semibold text-teal-300">{totalRealizado}</span>
                </span>
                <span className="text-slate-600">·</span>
                <span className="text-slate-400">
                  Projetado: <span className="font-semibold text-amber-300">+{totalProjecao}</span>
                </span>
                <span className="text-slate-600">·</span>
                <span className="text-slate-400">
                  Gap: <span className={`font-semibold ${atinge ? "text-emerald-300" : "text-rose-300"}`}>
                    {atinge ? "✓ atinge" : `+${totalGap}`}
                  </span>
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-2">
                Projeção mantém o ritmo atual. Gap = quanto a mais por dia precisa para bater a meta.
              </p>
            </div>
          )}
        </div>

        {/* Gráfico */}
        <div className="rounded-xl bg-slate-800/50 border border-white/5 p-4">
          <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-cyan-400" />
              <h4 className="text-sm font-semibold text-slate-200">
                Volume dia a dia (com projeção e gap nos dias futuros)
              </h4>
            </div>
            <div className="flex items-center gap-3 text-[10px] text-slate-400">
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm bg-teal-500" /> Realizado
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2 w-2 rounded-sm bg-amber-500" /> Projeção
              </span>
              {totalGap > 0 && (
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-sm bg-rose-500" /> Gap p/ meta
                </span>
              )}
            </div>
          </div>
          {porDia.length > 0 ? (
            <ResponsiveContainer width="100%" height={Math.max(320, Math.min(460, porDia.length * 30))}>
              <BarChart data={porDia} margin={{ top: 16, right: 20, left: 0, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                <XAxis
                  dataKey="dia"
                  tick={{ fill: "#94a3b8", fontSize: 11 }}
                  interval={porDia.length > 20 ? Math.floor(porDia.length / 15) : 0}
                />
                <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: "12px",
                    fontSize: "12px",
                    color: "#e2e8f0",
                  }}
                  labelFormatter={(label) => `Dia ${label}`}
                  formatter={(v: number, n: string) => {
                    const labels: Record<string, string> = {
                      realizado: "Realizado",
                      projecao: "Projeção",
                      gap: "Gap p/ meta",
                    };
                    return [`${v}`, labels[n] ?? n];
                  }}
                />
                <Bar dataKey="realizado" stackId="a" fill="#14b8a6" radius={[0, 0, 0, 0]}>
                  <LabelList
                    dataKey="realizado"
                    position="top"
                    fill="#5eead4"
                    fontSize={10}
                    fontWeight={600}
                    formatter={(v: number, _n: unknown, entry: { payload?: { projecao: number; gap: number } }) => {
                      const p = entry?.payload;
                      // Só mostra label em cima do realizado se NÃO houver projeção/gap (senão fica empilhado)
                      if (p && (p.projecao > 0 || p.gap > 0)) return "";
                      return v > 0 ? v : "";
                    }}
                  />
                </Bar>
                <Bar dataKey="projecao" stackId="a" fill="#f59e0b" />
                <Bar dataKey="gap" stackId="a" fill="#f43f5e" radius={[6, 6, 0, 0]}>
                  <LabelList
                    dataKey="gap"
                    position="top"
                    fill="#fda4af"
                    fontSize={10}
                    fontWeight={600}
                    formatter={(v: number) => (v > 0 ? `+${v}` : "")}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <p className="text-xs text-slate-500 text-center py-8">Sem dados.</p>
          )}
        </div>

        {/* Gráfico de condomínios — fonte: endereço do cliente → condomínio */}
        <div className="rounded-xl bg-slate-800/50 border border-white/5 p-4 mt-4">
          <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-cyan-400" />
              <h4 className="text-sm font-semibold text-slate-200">
                Instalações por condomínio (Top 8)
              </h4>
            </div>
            <div className="flex items-center gap-3">
              <div className="text-[10px] text-slate-400">
                {totalConsiderado} instalaç{totalConsiderado !== 1 ? "ões" : "ão"} no período
                {semCondCount > 0 && (
                  <span className="ml-2 text-slate-500">· {semCondCount} sem cond.</span>
                )}
              </div>
              {allCondominios.length > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openAllCondominios();
                  }}
                  className="flex items-center gap-1 rounded-md border border-cyan-400/30 bg-cyan-400/10 px-2 py-1 text-[11px] font-medium text-cyan-300 hover:bg-cyan-400/20 transition-colors"
                  title="Ver gráfico completo com todos os condomínios"
                >
                  <Maximize2 className="h-3 w-3" />
                  Ver todos ({allCondominios.length})
                </button>
              )}
            </div>
          </div>
          {topCondominios.length > 0 ? (
            <div
              className="relative cursor-zoom-in"
              onClick={(e) => {
                e.stopPropagation();
                openAllCondominios();
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  openAllCondominios();
                }
              }}
              title="Clique para expandir e ver todos os condomínios"
            >
              <ResponsiveContainer width="100%" height={Math.max(240, topCondominios.length * 42)}>
                <BarChart
                  data={topCondominios}
                  layout="vertical"
                  margin={{ top: 8, right: 32, left: 8, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" horizontal={false} />
                  <XAxis type="number" tick={{ fill: "#94a3b8", fontSize: 11 }} allowDecimals={false} />
                  <YAxis
                    type="category"
                    dataKey="nome"
                    tick={{ fill: "#cbd5e1", fontSize: 11 }}
                    width={170}
                    interval={0}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0f172a",
                      border: "1px solid rgba(255,255,255,0.1)",
                      borderRadius: "12px",
                      fontSize: "12px",
                      color: "#e2e8f0",
                    }}
                    formatter={(v: number) => [`${v}`, "Instalações"]}
                  />
                  <Bar dataKey="qtd" fill="#06b6d4" radius={[0, 6, 6, 0]}>
                    {topCondominios.map((_, idx) => (
                      <Cell key={idx} fill={idx === 0 ? "#22d3ee" : "#0891b2"} />
                    ))}
                    <LabelList
                      dataKey="qtd"
                      position="right"
                      fill="#67e8f9"
                      fontSize={11}
                      fontWeight={600}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
              {/* Overlay transparente para capturar clique sem que o recharts intercepte */}
              <div className="absolute inset-0" aria-hidden="true" />
            </div>
          ) : (
            <p className="text-xs text-slate-500 text-center py-8">
              Sem condomínios identificados no período.
            </p>
          )}
        </div>
      </div>

      {/* Sub-modal: gráfico completo de TODOS os condomínios (renderizado via Portal) */}
      {showAllCondominios && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm"
          onClick={() => {
            if (openingExpandedChartRef.current) return;
            setShowAllCondominios(false);
          }}
        >
          <div
            className="w-full max-w-6xl max-h-[92vh] overflow-y-auto rounded-2xl bg-slate-900/95 border border-white/10 p-6 shadow-2xl animate-fade-in mx-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Building2 className="h-5 w-5 text-cyan-400" />
                <div>
                  <h3 className="text-lg font-semibold text-slate-100">
                    Instalações por condomínio — completo
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    {allCondominios.length} condomínios · {totalConsiderado} instalações
                    {semCondCount > 0 && ` · ${semCondCount} sem condomínio`}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowAllCondominios(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/5 transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-800/50 border border-white/5 p-4">
              <ResponsiveContainer
                width="100%"
                height={Math.max(320, allCondominios.length * 32)}
              >
                <BarChart
                  data={allCondominios}
                  layout="vertical"
                  margin={{ top: 8, right: 48, left: 8, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" horizontal={false} />
                  <XAxis type="number" tick={{ fill: "#94a3b8", fontSize: 11 }} allowDecimals={false} />
                  <YAxis
                    type="category"
                    dataKey="nome"
                    tick={{ fill: "#cbd5e1", fontSize: 11 }}
                    width={240}
                    interval={0}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#0f172a",
                      border: "1px solid rgba(255,255,255,0.1)",
                      borderRadius: "12px",
                      fontSize: "12px",
                      color: "#e2e8f0",
                    }}
                    formatter={(v: number) => [`${v}`, "Instalações"]}
                  />
                  <Bar dataKey="qtd" fill="#06b6d4" radius={[0, 6, 6, 0]}>
                    {allCondominios.map((_, idx) => (
                      <Cell key={idx} fill={idx === 0 ? "#22d3ee" : idx < 8 ? "#0891b2" : "#0e7490"} />
                    ))}
                    <LabelList
                      dataKey="qtd"
                      position="right"
                      fill="#67e8f9"
                      fontSize={11}
                      fontWeight={600}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="mt-4 rounded-xl bg-slate-800/50 border border-white/5 overflow-hidden">
              <div className="max-h-[40vh] overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-900/95 backdrop-blur">
                    <tr className="border-b border-white/10 text-slate-400">
                      <th className="text-left px-4 py-2 font-medium">#</th>
                      <th className="text-left px-4 py-2 font-medium">Condomínio</th>
                      <th className="text-right px-4 py-2 font-medium">Instalações</th>
                      <th className="text-right px-4 py-2 font-medium">% do total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allCondominios.map((row, idx) => {
                      const pct = totalConsiderado > 0 ? (row.qtd / totalConsiderado) * 100 : 0;
                      return (
                        <tr key={row.nome} className="border-b border-white/5 hover:bg-white/[0.03]">
                          <td className="px-4 py-2 text-slate-500">{idx + 1}</td>
                          <td className="px-4 py-2 text-slate-200">{row.nome}</td>
                          <td className="px-4 py-2 text-right font-semibold text-cyan-300">{row.qtd}</td>
                          <td className="px-4 py-2 text-right text-slate-400">{pct.toFixed(1).replace(".", ",")}%</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default InstalacoesPeriodoModal;
