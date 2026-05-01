import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, startOfMonth, startOfWeek, startOfDay, subYears } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, Legend, LabelList,
} from "recharts";
import { TrendingUp, DollarSign, Receipt, ShoppingBag, Building2, Calendar as CalendarIcon } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import ModalCloseButton from "@/components/ModalCloseButton";

interface VendedorPapModalProps {
  isOpen: boolean;
  onClose: () => void;
  sellerId: string;
  sellerName: string;
}

type Preset = "ano" | "mes" | "semana" | "dia" | "custom";

interface VendaDetalhe {
  id: string;
  idCliente: string;
  nome: string;
  plano: string;
  condominio: string;
  mensalidade: number;
  status: string;
  dataReferencia: string;
  dataCancelamento: string;
}

interface CondAgg {
  condominio: string;
  vendas: number;
  totalValor: number;
}

interface PapPayload {
  count: number;
  totalValor: number;
  ticketMedio: number;
  ativas: number;
  canceladas: number;
  porCondominio: CondAgg[];
  vendas: VendaDetalhe[];
}

const tooltipStyle = {
  contentStyle: {
    backgroundColor: "#0f172a",
    border: "1px solid rgba(255,255,255,0.1)",
    borderRadius: "12px",
    fontSize: "12px",
    color: "#e2e8f0",
  },
};

const fmtMoeda = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2 });

const VendedorPapModal = ({ isOpen, onClose, sellerId, sellerName }: VendedorPapModalProps) => {
  const today = new Date();
  const minDate = format(subYears(today, 1), "yyyy-MM-dd");
  const maxDate = format(today, "yyyy-MM-dd");

  const [preset, setPreset] = useState<Preset>("mes");
  const [startDate, setStartDate] = useState<string>(format(startOfMonth(today), "yyyy-MM-dd"));
  const [endDate, setEndDate] = useState<string>(maxDate);
  const [showVendasModal, setShowVendasModal] = useState(false);
  const [filtroStatus, setFiltroStatus] = useState<"todos" | "ativos" | "inativos">("todos");

  const aplicarPreset = (p: Preset) => {
    setPreset(p);
    const t = new Date();
    if (p === "ano") {
      setStartDate(format(subYears(t, 1), "yyyy-MM-dd"));
      setEndDate(format(t, "yyyy-MM-dd"));
    } else if (p === "mes") {
      setStartDate(format(startOfMonth(t), "yyyy-MM-dd"));
      setEndDate(format(t, "yyyy-MM-dd"));
    } else if (p === "semana") {
      setStartDate(format(startOfWeek(t, { weekStartsOn: 1 }), "yyyy-MM-dd"));
      setEndDate(format(t, "yyyy-MM-dd"));
    } else if (p === "dia") {
      const hoje = format(startOfDay(t), "yyyy-MM-dd");
      setStartDate(hoje);
      setEndDate(hoje);
    }
  };

  const dadosQuery = useQuery<PapPayload>({
    enabled: isOpen && Boolean(sellerId),
    queryKey: ["pap-vendedor-historico", sellerId, startDate, endDate],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("comercial-vendedor-pap", {
        body: { sellerId, startDate, endDate },
      });
      if (error) throw error;
      return {
        count: Number(data?.count ?? 0),
        totalValor: Number(data?.totalValor ?? 0),
        ticketMedio: Number(data?.ticketMedio ?? 0),
        ativas: Number(data?.ativas ?? 0),
        canceladas: Number(data?.canceladas ?? 0),
        porCondominio: Array.isArray(data?.porCondominio) ? data.porCondominio : [],
        vendas: Array.isArray(data?.vendas) ? data.vendas : [],
      };
    },
    staleTime: 2 * 60 * 1000,
  });

  const dados = dadosQuery.data;
  const loading = dadosQuery.isLoading;

  const ativasVsCanceladas = [
    { name: "Vendas ativas", value: dados?.ativas ?? 0, color: "#10b981" },
    { name: "Cancelados / inativos", value: dados?.canceladas ?? 0, color: "#ef4444" },
  ];
  const totalParaPercent = ativasVsCanceladas.reduce((s, x) => s + x.value, 0);
  const taxaAtivos = totalParaPercent > 0 ? (ativasVsCanceladas[0].value / totalParaPercent) * 100 : 0;
  const taxaCancelados = totalParaPercent > 0 ? 100 - taxaAtivos : 0;
  // Garante que a soma dos percentuais exibidos seja exatamente 100% (evita 98% + 3% = 101%)
  const pctAtivosFmt = totalParaPercent > 0 ? Number(taxaAtivos.toFixed(1)) : 0;
  const pctCanceladosFmt = totalParaPercent > 0 ? Number((100 - pctAtivosFmt).toFixed(1)) : 0;
  const pctMap: Record<string, number> = {
    "Vendas ativas": pctAtivosFmt,
    "Cancelados / inativos": pctCanceladosFmt,
  };
  const vendasPorCondominio = (dados?.porCondominio ?? []).slice(0, 10);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-6xl max-h-[92vh] overflow-y-auto rounded-2xl bg-slate-900/95 border border-white/10 p-6 shadow-2xl animate-fade-in mx-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between mb-5 gap-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-cyan-400">Vendedor PAP</p>
            <h3 className="text-xl font-semibold text-slate-100 mt-0.5">{sellerName}</h3>
            <p className="text-xs text-slate-400 mt-1">
              {format(new Date(startDate + "T12:00:00"), "dd/MM/yyyy", { locale: ptBR })} —{" "}
              {format(new Date(endDate + "T12:00:00"), "dd/MM/yyyy", { locale: ptBR })}
            </p>
          </div>
          <ModalCloseButton onClick={onClose} />
        </div>

        <div className="rounded-xl bg-slate-800/40 border border-white/5 p-3 mb-5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400 mr-1 flex items-center gap-1.5">
              <CalendarIcon className="h-3.5 w-3.5" /> Período
            </span>
            {([
              { k: "dia", l: "Hoje" },
              { k: "semana", l: "Semana" },
              { k: "mes", l: "Mês atual" },
              { k: "ano", l: "Último ano" },
            ] as { k: Preset; l: string }[]).map((b) => (
              <button
                key={b.k}
                onClick={() => aplicarPreset(b.k)}
                className={`text-[11px] font-medium px-3 py-1.5 rounded-full border transition-colors ${
                  preset === b.k
                    ? "bg-cyan-500/20 border-cyan-500/40 text-cyan-300"
                    : "bg-slate-800/60 border-white/5 text-slate-400 hover:text-slate-200"
                }`}
              >
                {b.l}
              </button>
            ))}
            <div className="flex items-center gap-2 ml-auto">
              <input
                type="date" min={minDate} max={maxDate} value={startDate}
                onChange={(e) => { setPreset("custom"); setStartDate(e.target.value); }}
                className="bg-slate-900/60 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/40"
              />
              <span className="text-xs text-slate-500">até</span>
              <input
                type="date" min={minDate} max={maxDate} value={endDate}
                onChange={(e) => { setPreset("custom"); setEndDate(e.target.value); }}
                className="bg-slate-900/60 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/40"
              />
            </div>
          </div>
          <p className="text-[10px] text-slate-500 mt-2">
            Calendário limitado ao último ano ({minDate} até {maxDate}).
          </p>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="h-28 bg-slate-800/50 rounded-xl animate-pulse" />
            ))}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
              <button
                type="button"
                onClick={() => setShowVendasModal(true)}
                className="text-left rounded-xl bg-gradient-to-br from-cyan-500/10 to-blue-500/10 border border-cyan-500/20 p-4 hover:border-cyan-400/60 hover:from-cyan-500/20 hover:to-blue-500/20 transition-all cursor-pointer group"
                title="Ver lista de vendas"
              >
                <div className="flex items-center gap-2 mb-2">
                  <ShoppingBag className="h-4 w-4 text-cyan-400" />
                  <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Nº de vendas</p>
                </div>
                <p className="text-2xl font-bold text-cyan-300 group-hover:text-cyan-200">{dados?.count ?? 0}</p>
                <p className="text-[10px] text-cyan-400/70 mt-1 group-hover:text-cyan-300">Clique para ver detalhes →</p>
              </button>
              <div className="rounded-xl bg-gradient-to-br from-emerald-500/10 to-cyan-500/10 border border-emerald-500/20 p-4">
                <div className="flex items-center gap-2 mb-2">
                  <DollarSign className="h-4 w-4 text-emerald-400" />
                  <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Total mensalidades</p>
                </div>
                <p className="text-xl font-bold text-emerald-300">{fmtMoeda(dados?.totalValor ?? 0)}</p>
              </div>
              <div className="rounded-xl bg-gradient-to-br from-amber-500/10 to-orange-500/10 border border-amber-500/20 p-4">
                <div className="flex items-center gap-2 mb-2">
                  <Receipt className="h-4 w-4 text-amber-400" />
                  <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Ticket médio</p>
                </div>
                <p className="text-xl font-bold text-amber-300">{fmtMoeda(dados?.ticketMedio ?? 0)}</p>
              </div>
              <div className="rounded-xl bg-gradient-to-br from-violet-500/10 to-fuchsia-500/10 border border-violet-500/20 p-4">
                <div className="flex items-center gap-2 mb-2">
                  <TrendingUp className="h-4 w-4 text-violet-400" />
                  <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Qualidade (ativas)</p>
                </div>
                <p className="text-2xl font-bold text-violet-300">{taxaAtivos.toFixed(0)}%</p>
              </div>
            </div>

            <div className="grid gap-5 md:grid-cols-2">
              <div className="rounded-xl bg-slate-800/40 border border-white/5 p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Building2 className="h-4 w-4 text-cyan-400" />
                  <h4 className="text-sm font-semibold text-slate-200">Vendas em condomínios</h4>
                </div>
                {vendasPorCondominio.length > 0 ? (
                  <ResponsiveContainer width="100%" height={Math.max(280, vendasPorCondominio.length * 28)}>
                    <BarChart data={vendasPorCondominio} layout="vertical" margin={{ left: 10, right: 40 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                      <XAxis type="number" tick={{ fill: "#94a3b8", fontSize: 11 }} allowDecimals={false} />
                      <YAxis type="category" dataKey="condominio" width={140} tick={{ fill: "#94a3b8", fontSize: 10 }} />
                      <Tooltip {...tooltipStyle} />
                      <Bar dataKey="vendas" fill="#06b6d4" radius={[0, 6, 6, 0]}>
                        <LabelList
                          dataKey="vendas"
                          position="right"
                          style={{ fill: "#e2e8f0", fontSize: 11, fontWeight: 700 }}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="text-xs text-slate-500 text-center py-12">Sem vendas em condomínios no período.</p>
                )}
              </div>

              <div className="rounded-xl bg-slate-800/40 border border-white/5 p-4">
                <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-emerald-400" />
                    <h4 className="text-sm font-semibold text-slate-200">Qualidade das vendas</h4>
                  </div>
                  {totalParaPercent > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-xs font-bold text-red-400">
                      {pctCanceladosFmt.toFixed(1).replace(".", ",")}% cancelados
                    </span>
                  )}
                </div>
                {totalParaPercent > 0 ? (
                  <>
                    <ResponsiveContainer width="100%" height={240}>
                      <PieChart>
                        <Pie
                          data={ativasVsCanceladas}
                          cx="50%"
                          cy="50%"
                          innerRadius="55%"
                          outerRadius="80%"
                          dataKey="value"
                          stroke="rgba(15,23,42,0.8)"
                          strokeWidth={2}
                          label={({ name, percent }) => {
                            if (percent <= 0.05) return "";
                            const v = (pctMap[name as string] ?? percent * 100);
                            return `${v.toFixed(1).replace(".", ",")}%`;
                          }}
                          labelLine={false}
                          isAnimationActive={false}
                        >
                          {ativasVsCanceladas.map((d, i) => (
                            <Cell key={i} fill={d.color} />
                          ))}
                        </Pie>
                        <Tooltip
                          {...tooltipStyle}
                          itemStyle={{ color: "#e2e8f0" }}
                          labelStyle={{ color: "#f1f5f9", fontWeight: 600 }}
                          formatter={(value: number, name: string) => [`${value} venda${value === 1 ? "" : "s"}`, name]}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                       {ativasVsCanceladas.map((d) => {
                         const pct = pctMap[d.name] ?? 0;
                         const isCancel = d.name === "Cancelados / inativos";
                         return (
                          <div
                            key={d.name}
                            className="rounded-lg border border-white/5 bg-slate-900/40 px-3 py-2"
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className="inline-block h-2.5 w-2.5 rounded-sm shrink-0"
                                style={{ backgroundColor: d.color }}
                              />
                              <span className="text-[11px] font-medium text-slate-300 truncate">{d.name}</span>
                            </div>
                            <p className="mt-1 text-lg font-bold text-slate-100 leading-tight">
                              {d.value}
                              <span className={`ml-1.5 text-xs font-bold ${isCancel ? "text-red-400" : "text-emerald-400"}`}>
                                ({pct.toFixed(1).replace(".", ",")}%)
                              </span>
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-slate-500 text-center py-12">Sem vendas no período.</p>
                )}
                <p className="text-[11px] text-slate-500 text-center mt-3">
                  Vendas ativas vs canceladas/inativas no período (status do contrato no IXC).
                </p>
              </div>
            </div>
          </>
        )}
      </div>

      {showVendasModal && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onClick={() => setShowVendasModal(false)}
        >
          <div
            className="w-full max-w-5xl max-h-[90vh] overflow-hidden flex flex-col rounded-2xl bg-slate-900/95 border border-white/10 shadow-2xl animate-fade-in"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 p-5 border-b border-white/10">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-cyan-400">Detalhe das vendas</p>
                <h3 className="text-lg font-semibold text-slate-100 mt-0.5">{sellerName}</h3>
                <p className="text-xs text-slate-400 mt-1">
                  {format(new Date(startDate + "T12:00:00"), "dd/MM/yyyy", { locale: ptBR })} —{" "}
                  {format(new Date(endDate + "T12:00:00"), "dd/MM/yyyy", { locale: ptBR })}
                </p>
              </div>
              <ModalCloseButton onClick={() => setShowVendasModal(false)} />
            </div>

            <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-white/10 bg-slate-900/60">
              <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400 mr-1">Filtrar:</span>
              {([
                { k: "todos", l: `Todos (${dados?.vendas.length ?? 0})`, cls: "cyan" },
                { k: "ativos", l: `Ativos (${dados?.ativas ?? 0})`, cls: "emerald" },
                { k: "inativos", l: `Inativos (${dados?.canceladas ?? 0})`, cls: "red" },
              ] as { k: typeof filtroStatus; l: string; cls: string }[]).map((b) => {
                const active = filtroStatus === b.k;
                const colorMap: Record<string, string> = {
                  cyan: "bg-cyan-500/20 border-cyan-500/40 text-cyan-300",
                  emerald: "bg-emerald-500/20 border-emerald-500/40 text-emerald-300",
                  red: "bg-red-500/20 border-red-500/40 text-red-300",
                };
                return (
                  <button
                    key={b.k}
                    onClick={() => setFiltroStatus(b.k)}
                    className={`text-[11px] font-medium px-3 py-1.5 rounded-full border transition-colors ${
                      active
                        ? colorMap[b.cls]
                        : "bg-slate-800/60 border-white/5 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {b.l}
                  </button>
                );
              })}
            </div>

            <div className="overflow-auto flex-1">
              {(() => {
                const lista = (dados?.vendas ?? []).filter((v) => {
                  if (filtroStatus === "ativos") return v.status === "A";
                  if (filtroStatus === "inativos") return v.status !== "A";
                  return true;
                });
                if (!lista.length) {
                  return (
                    <p className="text-xs text-slate-500 text-center py-12">
                      Nenhuma venda encontrada para este filtro.
                    </p>
                  );
                }
                return (
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-slate-900/95 backdrop-blur z-10">
                      <tr className="text-left border-b border-white/10">
                        <th className="px-4 py-2.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">Cliente</th>
                        <th className="px-4 py-2.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">Status</th>
                        {filtroStatus === "inativos" && (
                          <th className="px-4 py-2.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">Cancelado em</th>
                        )}
                        <th className="px-4 py-2.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">Condomínio</th>
                        <th className="px-4 py-2.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">Plano</th>
                        <th className="px-4 py-2.5 text-[11px] font-medium uppercase tracking-wider text-slate-400 text-right">Mensalidade</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lista.map((v) => {
                        const ativo = v.status === "A";
                        const dataCanc = v.dataCancelamento
                          ? format(new Date(v.dataCancelamento + "T12:00:00"), "dd/MM/yyyy", { locale: ptBR })
                          : "—";
                        return (
                          <tr key={v.id} className="border-b border-white/5 hover:bg-slate-800/40">
                            <td className="px-4 py-2.5 text-xs">
                              <div className="text-slate-200 font-medium">{v.nome}</div>
                              {v.idCliente && (
                                <div className="text-[10px] text-slate-500 mt-0.5">ID: {v.idCliente}</div>
                              )}
                            </td>
                            <td className="px-4 py-2.5">
                              <span
                                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                                  ativo
                                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                                    : "border-red-500/30 bg-red-500/10 text-red-400"
                                }`}
                              >
                                <span
                                  className={`h-1.5 w-1.5 rounded-full ${ativo ? "bg-emerald-400" : "bg-red-400"}`}
                                />
                                {ativo ? "Ativo" : "Inativo"}
                              </span>
                            </td>
                            {filtroStatus === "inativos" && (
                              <td className="px-4 py-2.5 text-red-300 text-xs tabular-nums">{dataCanc}</td>
                            )}
                            <td className="px-4 py-2.5 text-slate-300 text-xs">{v.condominio}</td>
                            <td className="px-4 py-2.5 text-slate-300 text-xs">{v.plano}</td>
                            <td className="px-4 py-2.5 text-emerald-300 text-xs font-semibold text-right tabular-nums">
                              {fmtMoeda(v.mensalidade)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="sticky bottom-0 bg-slate-900/95 backdrop-blur">
                      <tr className="border-t border-white/10">
                        <td colSpan={filtroStatus === "inativos" ? 5 : 4} className="px-4 py-2.5 text-[11px] uppercase tracking-wider text-slate-400 font-medium">
                          Total ({lista.length} venda{lista.length === 1 ? "" : "s"})
                        </td>
                        <td className="px-4 py-2.5 text-emerald-300 text-sm font-bold text-right tabular-nums">
                          {fmtMoeda(lista.reduce((s, v) => s + (v.mensalidade ?? 0), 0))}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default VendedorPapModal;
