import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, startOfMonth, startOfWeek, startOfDay, subYears } from "date-fns";
import { ptBR } from "date-fns/locale";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from "recharts";
import { TrendingUp, DollarSign, Receipt, ShoppingBag, Building2, Calendar as CalendarIcon } from "lucide-react";
import devlem1 from "@/services/devlem1";
import ModalCloseButton from "@/components/ModalCloseButton";

interface VendedorPapModalProps {
  isOpen: boolean;
  onClose: () => void;
  sellerId: string;
  sellerName: string;
}

type Preset = "ano" | "mes" | "semana" | "dia" | "custom";

const COLORS = ["#06b6d4", "#f59e0b", "#10b981", "#8b5cf6", "#ef4444", "#3b82f6", "#ec4899", "#14b8a6", "#f97316", "#6366f1"];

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

const normalizeIxcDate = (value?: string | null) => {
  if (!value) return undefined;
  const n = String(value).substring(0, 10);
  if (n === "0000-00-00") return undefined;
  return n;
};

const getDataBase = (c: any): string | undefined =>
  normalizeIxcDate(c.data_base) ??
  normalizeIxcDate(c.data) ??
  normalizeIxcDate(c.data_cadastro_sistema) ??
  normalizeIxcDate(c.data_primeira_assinatura);

const getDataAtivacao = (c: any) => normalizeIxcDate(c.data_ativacao);

const getDataReferencia = (c: any) => getDataAtivacao(c) ?? getDataBase(c);

const VendedorPapModal = ({ isOpen, onClose, sellerId, sellerName }: VendedorPapModalProps) => {
  const today = new Date();
  const minDate = format(subYears(today, 1), "yyyy-MM-dd");
  const maxDate = format(today, "yyyy-MM-dd");

  const [preset, setPreset] = useState<Preset>("mes");
  const [startDate, setStartDate] = useState<string>(format(startOfMonth(today), "yyyy-MM-dd"));
  const [endDate, setEndDate] = useState<string>(maxDate);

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

  // Busca todos os contratos do vendedor no último ano (para suportar filtros internos sem refazer requisição).
  const contratosQuery = useQuery({
    enabled: isOpen && Boolean(sellerId),
    queryKey: ["pap_vendedor_contratos", sellerId],
    queryFn: async () => {
      const res = await devlem1.contratos({
        rp: 5000,
        sortname: "data_ativacao",
        sortorder: "desc",
      });
      return res.registros ?? [];
    },
    staleTime: 2 * 60 * 1000,
  });

  // Busca clientes/condomínios para enriquecer (lazy)
  const condominiosQuery = useQuery({
    enabled: isOpen && Boolean(sellerId),
    queryKey: ["pap_vendedor_condominios"],
    queryFn: async () => {
      const [clientes, condominios] = await Promise.all([
        devlem1.clientes({ rp: 5000 }).catch(() => ({ registros: [] as any[] })),
        devlem1.condominios({ rp: 2000 }).catch(() => ({ registros: [] as any[] })),
      ]);
      const condMap = new Map<string, string>();
      for (const cd of condominios.registros ?? []) {
        if (cd?.id != null) condMap.set(String(cd.id), String(cd.condominio ?? cd.nome ?? `Cond #${cd.id}`));
      }
      const clienteCondMap = new Map<string, string>();
      for (const cli of clientes.registros ?? []) {
        const idCliente = String(cli?.id ?? "").trim();
        if (!idCliente) continue;
        const idCond = String(cli?.id_condominio ?? "").trim();
        const nomeCond = idCond && idCond !== "0" ? condMap.get(idCond) ?? "" : "";
        if (nomeCond) clienteCondMap.set(idCliente, nomeCond);
      }
      return clienteCondMap;
    },
    staleTime: 5 * 60 * 1000,
  });

  const clienteCondominioMap = condominiosQuery.data ?? new Map<string, string>();

  const todasVendas = useMemo(() => {
    const arr = contratosQuery.data ?? [];
    return arr.filter((c: any) => String(c.id_vendedor_ativ ?? "") === String(sellerId));
  }, [contratosQuery.data, sellerId]);

  const vendasFiltradas = useMemo(() => {
    return todasVendas.filter((c: any) => {
      const d = getDataReferencia(c);
      return Boolean(d && d >= startDate && d <= endDate);
    });
  }, [todasVendas, startDate, endDate]);

  // Métricas
  const numeroVendas = vendasFiltradas.length;

  const valorTotalMensalidades = useMemo(() => {
    return vendasFiltradas.reduce((sum: number, c: any) => {
      const raw = c.valor_contrato ?? c.valor_plano ?? c.mensalidade ?? c.comissao ?? "0";
      const n = parseFloat(String(raw).replace(",", "."));
      return sum + (Number.isFinite(n) ? n : 0);
    }, 0);
  }, [vendasFiltradas]);

  const ticketMedio = numeroVendas > 0 ? valorTotalMensalidades / numeroVendas : 0;

  const vendasPorCondominio = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const c of vendasFiltradas) {
      const idCli = String((c as any).id_cliente ?? "").trim();
      const cond = clienteCondominioMap.get(idCli) || "Sem condomínio";
      mapa.set(cond, (mapa.get(cond) ?? 0) + 1);
    }
    return Array.from(mapa.entries())
      .map(([condominio, vendas]) => ({ condominio, vendas }))
      .sort((a, b) => b.vendas - a.vendas)
      .slice(0, 10);
  }, [vendasFiltradas, clienteCondominioMap]);

  const ativasVsCanceladas = useMemo(() => {
    let ativas = 0;
    let canceladas = 0;
    for (const c of vendasFiltradas) {
      const status = String((c as any).status ?? "").toUpperCase();
      // A = ativo, D/I/C = inativo/cancelado/desativado/inadimplente
      if (status === "A") ativas++;
      else canceladas++;
    }
    return [
      { name: "Vendas ativas", value: ativas, color: "#10b981" },
      { name: "Cancelados / inativos", value: canceladas, color: "#ef4444" },
    ];
  }, [vendasFiltradas]);

  const totalParaPercent = ativasVsCanceladas.reduce((s, x) => s + x.value, 0);
  const taxaAtivos = totalParaPercent > 0 ? (ativasVsCanceladas[0].value / totalParaPercent) * 100 : 0;

  if (!isOpen) return null;

  const loading = contratosQuery.isLoading || condominiosQuery.isLoading;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm" onClick={onClose}>
      <div
        className="w-full max-w-6xl max-h-[92vh] overflow-y-auto rounded-2xl bg-slate-900/95 border border-white/10 p-6 shadow-2xl animate-fade-in mx-4"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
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

        {/* Filtros de período */}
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
                type="date"
                min={minDate}
                max={maxDate}
                value={startDate}
                onChange={(e) => {
                  setPreset("custom");
                  setStartDate(e.target.value);
                }}
                className="bg-slate-900/60 border border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-cyan-500/40"
              />
              <span className="text-xs text-slate-500">até</span>
              <input
                type="date"
                min={minDate}
                max={maxDate}
                value={endDate}
                onChange={(e) => {
                  setPreset("custom");
                  setEndDate(e.target.value);
                }}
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
            {/* KPIs */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
              <div className="rounded-xl bg-gradient-to-br from-cyan-500/10 to-blue-500/10 border border-cyan-500/20 p-4">
                <div className="flex items-center gap-2 mb-2">
                  <ShoppingBag className="h-4 w-4 text-cyan-400" />
                  <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Nº de vendas</p>
                </div>
                <p className="text-2xl font-bold text-cyan-300">{numeroVendas}</p>
              </div>
              <div className="rounded-xl bg-gradient-to-br from-emerald-500/10 to-cyan-500/10 border border-emerald-500/20 p-4">
                <div className="flex items-center gap-2 mb-2">
                  <DollarSign className="h-4 w-4 text-emerald-400" />
                  <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Total mensalidades</p>
                </div>
                <p className="text-xl font-bold text-emerald-300">{fmtMoeda(valorTotalMensalidades)}</p>
              </div>
              <div className="rounded-xl bg-gradient-to-br from-amber-500/10 to-orange-500/10 border border-amber-500/20 p-4">
                <div className="flex items-center gap-2 mb-2">
                  <Receipt className="h-4 w-4 text-amber-400" />
                  <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Ticket médio</p>
                </div>
                <p className="text-xl font-bold text-amber-300">{fmtMoeda(ticketMedio)}</p>
              </div>
              <div className="rounded-xl bg-gradient-to-br from-violet-500/10 to-fuchsia-500/10 border border-violet-500/20 p-4">
                <div className="flex items-center gap-2 mb-2">
                  <TrendingUp className="h-4 w-4 text-violet-400" />
                  <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">Qualidade (ativas)</p>
                </div>
                <p className="text-2xl font-bold text-violet-300">{taxaAtivos.toFixed(0)}%</p>
              </div>
            </div>

            {/* Charts */}
            <div className="grid gap-5 md:grid-cols-2">
              <div className="rounded-xl bg-slate-800/40 border border-white/5 p-4">
                <div className="flex items-center gap-2 mb-3">
                  <Building2 className="h-4 w-4 text-cyan-400" />
                  <h4 className="text-sm font-semibold text-slate-200">Vendas em condomínios</h4>
                </div>
                {vendasPorCondominio.length > 0 ? (
                  <ResponsiveContainer width="100%" height={280}>
                    <BarChart data={vendasPorCondominio} layout="vertical" margin={{ left: 10, right: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                      <XAxis type="number" tick={{ fill: "#94a3b8", fontSize: 11 }} allowDecimals={false} />
                      <YAxis type="category" dataKey="condominio" width={140} tick={{ fill: "#94a3b8", fontSize: 10 }} />
                      <Tooltip {...tooltipStyle} />
                      <Bar dataKey="vendas" fill="#06b6d4" radius={[0, 6, 6, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="text-xs text-slate-500 text-center py-12">Sem vendas em condomínios no período.</p>
                )}
              </div>

              <div className="rounded-xl bg-slate-800/40 border border-white/5 p-4">
                <div className="flex items-center gap-2 mb-3">
                  <TrendingUp className="h-4 w-4 text-emerald-400" />
                  <h4 className="text-sm font-semibold text-slate-200">Qualidade das vendas</h4>
                </div>
                {totalParaPercent > 0 ? (
                  <ResponsiveContainer width="100%" height={280}>
                    <PieChart>
                      <Pie
                        data={ativasVsCanceladas}
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={100}
                        dataKey="value"
                        label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                        labelLine={false}
                      >
                        {ativasVsCanceladas.map((d, i) => (
                          <Cell key={i} fill={d.color} />
                        ))}
                      </Pie>
                      <Tooltip {...tooltipStyle} />
                      <Legend wrapperStyle={{ fontSize: "11px", color: "#94a3b8" }} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <p className="text-xs text-slate-500 text-center py-12">Sem vendas no período.</p>
                )}
                <p className="text-[11px] text-slate-500 text-center mt-2">
                  Vendas ativas vs canceladas/inativas no período (status do contrato no IXC).
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default VendedorPapModal;
