import { useMemo, useState } from "react";
import { X, BarChart3, TrendingUp, Building2, Users } from "lucide-react";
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

interface VendasPeriodoModalProps {
  isOpen: boolean;
  onClose: () => void;
  startDate: string;
  endDate: string;
  /** Atendimentos/vendas do período (cada item precisa ter alguma data: data_abertura, criado_em, etc.) */
  vendas: Array<Record<string, unknown>>;
  /** Meta total do mês (ex: data.metaMes) */
  meta?: number;
  /** Quanto já está "garantido" no funil (Instaladas + Aguardando atual). Usado pra calcular o gap restante. */
  jaContratado?: number;
}

const fmtBr = (iso: string) => {
  const [y, m, d] = iso.substring(0, 10).split("-");
  return `${d}/${m}/${y}`;
};

const todayIso = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

const extrairData = (a: Record<string, unknown>): string => {
  const raw = (a.data_abertura ?? a.criado_em ?? a.data_criacao ?? a.data_cadastro ?? "") as string;
  return String(raw).substring(0, 10);
};

const fmtMoney = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const BAR_COLORS = [
  "#22d3ee", "#10b981", "#f59e0b", "#8b5cf6", "#ef4444",
  "#3b82f6", "#ec4899", "#14b8a6", "#f97316", "#84cc16",
];

const VendasPeriodoModal = ({
  isOpen,
  onClose,
  startDate,
  endDate,
  vendas,
  meta = 0,
  jaContratado = 0,
}: VendasPeriodoModalProps) => {
  const [diaSelecionado, setDiaSelecionado] = useState<string | null>(null);

  const { porDia, mediaDia, totalDias, diasComVenda, totalRealizado, totalProjecao, totalGap, vendasRestantesParaMeta } = useMemo(() => {
    const mapa = new Map<string, number>();
    const start = new Date(`${startDate}T00:00:00`);
    const end = new Date(`${endDate}T00:00:00`);
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const dd = String(d.getDate()).padStart(2, "0");
      mapa.set(`${yyyy}-${mm}-${dd}`, 0);
    }
    for (const v of vendas) {
      const d = extrairData(v);
      if (!d || d === "0000-00-00") continue;
      if (d < startDate || d > endDate) continue;
      mapa.set(d, (mapa.get(d) ?? 0) + 1);
    }

    const hoje = todayIso();
    const diasOrdenados = Array.from(mapa.entries()).sort(([a], [b]) => a.localeCompare(b));

    let totalReal = 0;
    let diasAtivos = 0;
    for (const [iso, qtd] of diasOrdenados) {
      if (iso > hoje) continue;
      totalReal += qtd;
      const dt = new Date(`${iso}T00:00:00`);
      if (qtd > 0 && dt.getDay() !== 0) diasAtivos++;
    }
    const media = diasAtivos > 0 ? totalReal / diasAtivos : 0;

    const diasFuturosUteis: string[] = [];
    for (const [iso] of diasOrdenados) {
      if (iso <= hoje) continue;
      const dt = new Date(`${iso}T00:00:00`);
      if (dt.getDay() === 0) continue;
      diasFuturosUteis.push(iso);
    }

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

    const vendasRestantesMeta = Math.max(0, meta - jaContratado);
    const gapTotal = Math.max(0, vendasRestantesMeta - totalProj);

    const gapPorDia = new Map<string, number>();
    if (gapTotal > 0 && diasFuturosUteis.length > 0) {
      const base = Math.floor(gapTotal / diasFuturosUteis.length);
      const resto = gapTotal - base * diasFuturosUteis.length;
      diasFuturosUteis.forEach((iso, idx) => {
        const fromEnd = diasFuturosUteis.length - 1 - idx;
        const v = base + (fromEnd < resto ? 1 : 0);
        if (v > 0) gapPorDia.set(iso, v);
      });
    }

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
      diasComVenda: diasAtivos,
      totalRealizado: totalReal,
      totalProjecao: totalProj,
      totalGap: gapTotal,
      vendasRestantesParaMeta: vendasRestantesMeta,
    };
  }, [vendas, startDate, endDate, meta, jaContratado]);

  // Vendas do dia selecionado
  const vendasDoDia = useMemo(() => {
    if (!diaSelecionado) return [];
    return vendas.filter((v) => extrairData(v) === diaSelecionado);
  }, [vendas, diaSelecionado]);

  const porCondominio = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const v of vendasDoDia) {
      const cond = String((v as Record<string, unknown>).condominio ?? "").trim() || "Sem condomínio";
      mapa.set(cond, (mapa.get(cond) ?? 0) + 1);
    }
    return Array.from(mapa.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);
  }, [vendasDoDia]);

  const ticketMedioDia = useMemo(() => {
    if (vendasDoDia.length === 0) return 0;
    const total = vendasDoDia.reduce(
      (s, v) => s + Number((v as Record<string, unknown>).plano_valor ?? 0),
      0
    );
    return total / vendasDoDia.length;
  }, [vendasDoDia]);

  if (!isOpen) return null;

  const atinge = meta > 0 && totalGap === 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] overflow-y-auto rounded-2xl bg-slate-900/95 border border-white/10 p-6 shadow-2xl animate-fade-in mx-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-6">
          <div>
            <h3 className="text-lg font-semibold text-slate-100">
              Vendas no período — Volume diário
            </h3>
            <p className="text-sm text-slate-400 mt-1">
              De {fmtBr(startDate)} a {fmtBr(endDate)} — {totalRealizado} venda
              {totalRealizado !== 1 ? "s" : ""} realizada{totalRealizado !== 1 ? "s" : ""} em {diasComVenda} dia{diasComVenda !== 1 ? "s" : ""} úte{diasComVenda !== 1 ? "is" : "l"} ({totalDias} dia{totalDias !== 1 ? "s" : ""} no período)
            </p>
          </div>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/5 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid gap-3 md:grid-cols-2 mb-6">
          <div className="rounded-xl bg-gradient-to-br from-emerald-500/10 to-teal-500/10 border border-emerald-500/20 p-5 flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-500/20">
              <TrendingUp className="h-6 w-6 text-emerald-400" />
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
                Média / dia útil (seg-sáb)
              </p>
              <p className="text-3xl font-bold text-emerald-300">
                {mediaDia.toFixed(1).replace(".", ",")}
              </p>
            </div>
          </div>
          {meta > 0 && (
            <div className="rounded-xl bg-slate-800/50 border border-white/5 p-5">
              <p className="text-xs font-medium uppercase tracking-wider text-slate-400 mb-2">
                Meta: <span className="text-slate-200 font-semibold">{meta}</span> · Já contratado (Instaladas+Aguardando): <span className="text-slate-200 font-semibold">{jaContratado}</span>
              </p>
              <div className="flex items-center gap-3 flex-wrap text-[12px]">
                <span className="text-slate-400">
                  Vendas restantes p/ meta: <span className="font-semibold text-slate-200">{vendasRestantesParaMeta}</span>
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
                Gap = vendas adicionais que precisam ser fechadas além do ritmo atual para Instaladas+Aguardando atingir a meta.
              </p>
            </div>
          )}
        </div>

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
                <span className="h-2 w-2 rounded-sm bg-emerald-500" /> Realizado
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
          <p className="text-[11px] text-slate-500 mb-2">
            💡 Clique em uma barra verde (Realizado) para ver os clientes, planos e condomínios do dia.
          </p>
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
                  cursor={{ fill: "rgba(255,255,255,0.04)" }}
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
                <Bar
                  dataKey="realizado"
                  stackId="a"
                  fill="#10b981"
                  radius={[0, 0, 0, 0]}
                  cursor="pointer"
                  onClick={(payload: { iso?: string; realizado?: number }) => {
                    if (payload?.iso && (payload.realizado ?? 0) > 0) {
                      setDiaSelecionado(payload.iso);
                    }
                  }}
                >
                  <LabelList
                    dataKey="realizado"
                    position="top"
                    fill="#6ee7b7"
                    fontSize={10}
                    fontWeight={600}
                    formatter={(v: number, _n: unknown, entry: { payload?: { projecao: number; gap: number } }) => {
                      const p = entry?.payload;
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
      </div>

      {/* Sub-modal: detalhes do dia */}
      {diaSelecionado && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm"
          onClick={() => setDiaSelecionado(null)}
        >
          <div
            className="w-full max-w-6xl max-h-[90vh] overflow-y-auto rounded-2xl bg-slate-900/95 border border-white/10 p-6 shadow-2xl animate-fade-in mx-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="text-lg font-semibold text-slate-100">
                  Vendas em {fmtBr(diaSelecionado)}
                </h3>
                <p className="text-sm text-slate-400 mt-1">
                  {vendasDoDia.length} venda{vendasDoDia.length !== 1 ? "s" : ""} realizada{vendasDoDia.length !== 1 ? "s" : ""} no dia
                </p>
              </div>
              <button
                onClick={() => setDiaSelecionado(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/5 transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              {/* Tabela de clientes */}
              <div className="rounded-xl bg-slate-800/50 border border-white/5 p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Users className="h-4 w-4 text-emerald-400" />
                  <h4 className="text-sm font-semibold text-slate-200">
                    Clientes, planos e valores
                  </h4>
                </div>
                <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="sticky top-0 bg-slate-900/95 backdrop-blur">
                      <tr className="text-left text-slate-400 border-b border-white/5">
                        <th className="py-2 px-2 font-medium">Cliente</th>
                        <th className="py-2 px-2 font-medium">Plano</th>
                        <th className="py-2 px-2 font-medium text-right">Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {vendasDoDia.map((v, i) => {
                        const r = v as Record<string, unknown>;
                        const nome = String(r.cliente_nome ?? r.cliente ?? "—");
                        const plano = String(r.plano_nome ?? "—");
                        const valor = Number(r.plano_valor ?? 0);
                        return (
                          <tr key={i} className="border-b border-white/5 hover:bg-white/5">
                            <td className="py-2 px-2 text-slate-200">{nome}</td>
                            <td className="py-2 px-2 text-slate-300">{plano}</td>
                            <td className="py-2 px-2 text-right text-emerald-300 font-medium">
                              {valor > 0 ? fmtMoney(valor) : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="sticky bottom-0 bg-slate-900/95 backdrop-blur">
                      <tr className="border-t border-white/10">
                        <td className="py-2 px-2 text-slate-400 font-semibold" colSpan={2}>
                          Total
                        </td>
                        <td className="py-2 px-2 text-right text-emerald-300 font-bold">
                          {fmtMoney(
                            vendasDoDia.reduce(
                              (s, v) => s + Number((v as Record<string, unknown>).plano_valor ?? 0),
                              0
                            )
                          )}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-2 px-2 text-slate-400 font-semibold" colSpan={2}>
                          Ticket médio
                        </td>
                        <td className="py-2 px-2 text-right text-cyan-300 font-bold">
                          {fmtMoney(ticketMedioDia)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Vendas por condomínio (Top 10) */}
              <div className="rounded-xl bg-slate-800/50 border border-white/5 p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Building2 className="h-4 w-4 text-cyan-400" />
                  <h4 className="text-sm font-semibold text-slate-200">
                    Vendas por condomínio (Top 10)
                  </h4>
                </div>
                {porCondominio.length > 0 ? (
                  <ResponsiveContainer
                    width="100%"
                    height={Math.max(240, porCondominio.length * 42)}
                  >
                    <BarChart
                      data={porCondominio}
                      layout="vertical"
                      margin={{ top: 8, right: 32, left: 8, bottom: 8 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke="rgba(255,255,255,0.05)"
                        horizontal={false}
                      />
                      <XAxis
                        type="number"
                        tick={{ fill: "#94a3b8", fontSize: 11 }}
                        allowDecimals={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="name"
                        tick={{ fill: "#cbd5e1", fontSize: 11 }}
                        width={170}
                        interval={0}
                      />
                      <Tooltip
                        cursor={{ fill: "rgba(255,255,255,0.04)" }}
                        contentStyle={{
                          backgroundColor: "#0f172a",
                          border: "1px solid rgba(255,255,255,0.1)",
                          borderRadius: "12px",
                          fontSize: "12px",
                          color: "#e2e8f0",
                        }}
                        formatter={(v: number) => [`${v}`, "Vendas"]}
                      />
                      <Bar dataKey="value" radius={[0, 6, 6, 0]}>
                        {porCondominio.map((_, idx) => (
                          <Cell key={idx} fill={BAR_COLORS[idx % BAR_COLORS.length]} />
                        ))}
                        <LabelList
                          dataKey="value"
                          position="right"
                          fill="#e2e8f0"
                          fontSize={11}
                          fontWeight={600}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="text-xs text-slate-500 text-center py-12">Sem dados.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default VendasPeriodoModal;
