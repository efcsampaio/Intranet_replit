import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
  LabelList,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import type { ContaBancariaAgg, FilialAgg, TipoRecebAgg } from "@/hooks/useRecebimentosMes";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  inline?: boolean;
  porFilial: FilialAgg[];
  porTipoRecebimento?: TipoRecebAgg[];
  porContaBancaria?: ContaBancariaAgg[];
  projecaoPorFilial?: Record<string, number>;
  loading?: boolean;
}

// Mapeamento dos IDs IXC para nomes amigáveis
const FILIAL_NAMES: Record<string, string> = {
  "1": "ITMinds",
  "9": "FIVE",
  "10": "Argo",
};
const FILIAIS_VISIVEIS = ["1", "9", "10"];

// Paleta do comparativo: atual em ciano vivo para maior contraste no tema escuro
const COLOR_ATUAL = "#22d3ee"; // cyan-400
const COLOR_PROJ = "#60a5fa"; // blue-400

// Paleta para os tipos de recebimento (segue o tema do app — ciano/azul/emerald/violet)
const TIPO_COLORS = [
  "#22d3ee", // cyan-400
  "#60a5fa", // blue-400
  "#34d399", // emerald-400
  "#a78bfa", // violet-400
  "#f472b6", // pink-400
  "#fbbf24", // amber-400
  "#f87171", // red-400
  "#94a3b8", // slate-400
  "#2dd4bf", // teal-400
  "#c084fc", // purple-400
];

const CONTA_ORDER = [
  "SICREDI • ITMINDS",
  "CIELO • ITMINDS",
  "SICREDI • FIVE HORIZON",
  "SICREDI • HORIZON (ARGO)",
  "CIELO • ARGO",
  "SICREDI • VIRTU BANDA LARGA",
];

const normalizeContaKey = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

const CONTA_ORDER_MAP = new Map(CONTA_ORDER.map((conta, index) => [normalizeContaKey(conta), index]));

const fmt = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const RecebimentosFiliaisModal = ({
  open,
  onOpenChange,
  inline = false,
  porFilial,
  porTipoRecebimento = [],
  porContaBancaria = [],
  projecaoPorFilial = {},
  loading,
}: Props) => {
  const data = FILIAIS_VISIVEIS.map((id) => {
    const f = porFilial.find((x) => x.id === id);
    const projetado = Number(projecaoPorFilial[id] ?? 0);
    const atual = f?.total ?? 0;
    return {
      id,
      nome: FILIAL_NAMES[id],
      atual,
      projetado,
      titulos: f?.titulos ?? 0,
      clientes: f?.clientes ?? 0,
      pct: projetado > 0 ? (atual / projetado) * 100 : 0,
    };
  });

  const totalAtual = data.reduce((acc, d) => acc + d.atual, 0);
  const totalProj = data.reduce((acc, d) => acc + d.projetado, 0);

  const totalPorTipo = porTipoRecebimento.reduce((acc, t) => acc + t.total, 0);
  const tiposData = porTipoRecebimento.map((t) => ({
    ...t,
    pct: totalPorTipo > 0 ? (t.total / totalPorTipo) * 100 : 0,
  }));

  const totalPorConta = porContaBancaria.reduce((acc, c) => acc + c.total, 0);
  const contasData = porContaBancaria
    .map((c) => {
      const empresa = c.empresa || c.titular;
      const bancoEmpresa = [c.banco, empresa].filter(Boolean).join(" • ") || c.nome;
      const carteiras = c.carteiraId
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean)
        .join(", ");

      return {
        ...c,
        empresaOrdenacao: empresa || "",
        bancoEmpresa,
        carteirasLabel: carteiras ? `Carteiras ${carteiras}` : "Carteiras —",
        pct: totalPorConta > 0 ? (c.total / totalPorConta) * 100 : 0,
      };
    })
    .sort((a, b) => {
      const orderA = CONTA_ORDER_MAP.get(normalizeContaKey(a.bancoEmpresa)) ?? Number.MAX_SAFE_INTEGER;
      const orderB = CONTA_ORDER_MAP.get(normalizeContaKey(b.bancoEmpresa)) ?? Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) return orderA - orderB;
      const empresaCompare = a.empresaOrdenacao.localeCompare(b.empresaOrdenacao, "pt-BR");
      if (empresaCompare !== 0) return empresaCompare;
      return a.banco.localeCompare(b.banco, "pt-BR");
    });

  const content = (
    <div className={inline ? "mt-5 border-t border-white/10 pt-4 animate-fade-in" : "space-y-4"}>
      {!inline && (
        <DialogHeader>
          <DialogTitle>Recebimentos por filial — projetado vs atual</DialogTitle>
        </DialogHeader>
      )}

        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {data.map((d) => (
              <div
                key={d.id}
                className="min-w-0 rounded-lg border border-white/10 bg-white/[0.02] p-3"
              >
                <div className="text-sm font-bold uppercase tracking-wider text-white">
                  {d.nome}
                </div>
                <div className="mt-1 flex flex-col gap-0.5">
                  <span className="text-[10px] uppercase text-slate-500">Atual</span>
                  <span className="break-words text-lg font-bold leading-tight drop-shadow-[0_0_10px_rgba(34,211,238,0.35)] sm:text-base" style={{ color: COLOR_ATUAL }}>
                    {fmt(d.atual)}
                  </span>
                  <span className="text-[10px] uppercase text-slate-500 mt-1">Projetado</span>
                  <span className="break-words text-sm font-semibold" style={{ color: COLOR_PROJ }}>
                    {d.projetado > 0 ? fmt(d.projetado) : "—"}
                  </span>
                </div>
                {d.projetado > 0 && (
                  <div className="text-sm font-semibold text-white mt-1.5">
                    {d.pct.toFixed(1)}% da projeção
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="h-72 w-full min-w-0 rounded-lg border border-white/10 bg-[#020617] p-2 sm:p-3">
            {loading ? (
              <div className="flex h-full items-center justify-center text-sm text-slate-400">
                Carregando…
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} margin={{ top: 10, right: 8, left: -14, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                  <XAxis dataKey="nome" stroke="#94a3b8" fontSize={12} />
                  <YAxis
                    stroke="#94a3b8"
                    fontSize={11}
                    tickFormatter={(v) =>
                      v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)
                    }
                  />
                  <Tooltip
                    cursor={{ fill: "rgba(255,255,255,0.04)" }}
                    contentStyle={{
                      background: "#0b1220",
                      border: "1px solid rgba(255,255,255,0.1)",
                      borderRadius: 8,
                      color: "#e2e8f0",
                    }}
                    formatter={(value: number, name: string, item: any) => {
                      const proj = item?.payload?.projetado ?? 0;
                      if (name === "Atual" && proj > 0) {
                        const pct = (value / proj) * 100;
                        return [`${fmt(value)} (${pct.toFixed(1)}%)`, name];
                      }
                      return [fmt(value), name];
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12, color: "#94a3b8" }} />
                  <Bar dataKey="projetado" name="Projetado" fill={COLOR_PROJ} radius={[6, 6, 0, 0]} />
                  <Bar dataKey="atual" name="Atual" fill={COLOR_ATUAL} radius={[6, 6, 0, 0]}>
                    <LabelList
                      dataKey="pct"
                      position="top"
                      formatter={(v: number) => (v > 0 ? `${v.toFixed(1)}%` : "")}
                      style={{ fill: COLOR_ATUAL, fontSize: 11, fontWeight: 700 }}
                    />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-white/10 bg-white/[0.02] p-3 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-sm text-slate-400">Total atual</span>
              <span className="break-words text-lg font-bold leading-tight sm:text-base" style={{ color: COLOR_ATUAL }}>{fmt(totalAtual)}</span>
            </div>
            <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-white/10 bg-white/[0.02] p-3 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-sm text-slate-400">Total projetado</span>
              <span className="break-words text-lg font-semibold leading-tight sm:text-base" style={{ color: COLOR_PROJ }}>
                {fmt(totalProj)}
                {totalProj > 0 && (
                  <span className="ml-2 text-xs text-slate-400">
                    ({((totalAtual / totalProj) * 100).toFixed(1)}%)
                  </span>
                )}
              </span>
            </div>
          </div>

          {/* Recebimentos por tipo (canal) */}
          <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold uppercase tracking-wider text-white">
                Recebimentos por tipo
              </h3>
              <span className="text-xs text-slate-400">
                Total: <span className="text-white font-semibold">{fmt(totalPorTipo)}</span>
              </span>
            </div>

            {loading ? (
              <div className="flex h-48 items-center justify-center text-sm text-slate-400">
                Carregando…
              </div>
            ) : tiposData.length === 0 ? (
              <div className="flex h-32 items-center justify-center text-sm text-slate-400">
                Sem dados de tipo de recebimento no período.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Donut chart */}
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={tiposData}
                        dataKey="total"
                        nameKey="nome"
                        cx="50%"
                        cy="50%"
                        innerRadius={50}
                        outerRadius={85}
                        paddingAngle={2}
                        stroke="#020617"
                        strokeWidth={2}
                      >
                        {tiposData.map((_, i) => (
                          <Cell key={i} fill={TIPO_COLORS[i % TIPO_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{
                          background: "#0b1220",
                          border: "1px solid rgba(255,255,255,0.1)",
                          borderRadius: 8,
                          color: "#e2e8f0",
                        }}
                        formatter={(value: number, _n, item: any) => {
                          const pct = item?.payload?.pct ?? 0;
                          return [`${fmt(value)} (${pct.toFixed(1)}%)`, item?.payload?.nome];
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                {/* Lista detalhada */}
                <div className="flex flex-col gap-1.5 overflow-y-auto max-h-64 pr-1">
                  {tiposData.map((t, i) => (
                    <div
                      key={t.tipo}
                      className="flex items-center justify-between rounded-md border border-white/5 bg-white/[0.02] px-2.5 py-1.5"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-sm shrink-0"
                          style={{ background: TIPO_COLORS[i % TIPO_COLORS.length] }}
                        />
                        <span className="text-xs font-medium text-slate-100 truncate">
                          {t.nome}
                        </span>
                        <span className="text-[10px] text-slate-500 shrink-0">
                          ({t.titulos})
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-semibold text-white">
                          {fmt(t.total)}
                        </span>
                        <span className="text-[10px] text-slate-400 w-12 text-right">
                          {t.pct.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Recebimentos por conta bancária/carteira */}
          <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold uppercase tracking-wider text-white">
                Recebimentos por conta bancária
              </h3>
              <span className="text-xs text-slate-400">
                Total: <span className="text-white font-semibold">{fmt(totalPorConta)}</span>
              </span>
            </div>

            {loading ? (
              <div className="flex h-48 items-center justify-center text-sm text-slate-400">
                Carregando…
              </div>
            ) : contasData.length === 0 ? (
              <div className="flex h-32 items-center justify-center text-sm text-slate-400">
                Sem dados de contas bancárias no período.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={contasData} layout="vertical" margin={{ top: 8, right: 18, left: 12, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                      <XAxis
                        type="number"
                        stroke="#94a3b8"
                        fontSize={11}
                        tickFormatter={(v) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v))}
                      />
                      <YAxis type="category" dataKey="bancoEmpresa" stroke="#94a3b8" fontSize={11} width={118} />
                      <Tooltip
                        cursor={{ fill: "rgba(255,255,255,0.04)" }}
                        contentStyle={{
                          background: "#0b1220",
                          border: "1px solid rgba(255,255,255,0.1)",
                          borderRadius: 8,
                          color: "#e2e8f0",
                        }}
                        formatter={(value: number, _n, item: any) => {
                          const p = item?.payload;
                          return [`${fmt(value)} (${(p?.pct ?? 0).toFixed(1)}%)`, p?.carteirasLabel ?? "Carteiras"];
                        }}
                        labelFormatter={(label) => String(label)}
                      />
                      <Bar dataKey="total" name="Recebido" radius={[0, 6, 6, 0]}>
                        {contasData.map((_, i) => (
                          <Cell key={`conta-bar-${i}`} fill={TIPO_COLORS[i % TIPO_COLORS.length]} />
                        ))}
                        <LabelList dataKey="pct" position="right" formatter={(v: number) => `${v.toFixed(1)}%`} style={{ fill: "#e2e8f0", fontSize: 11, fontWeight: 600 }} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="flex flex-col gap-1.5 overflow-y-auto max-h-72 pr-1">
                  {contasData.map((c, i) => (
                    <div key={c.carteiraId} className="rounded-md border border-white/5 bg-white/[0.02] px-2.5 py-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="h-2.5 w-2.5 rounded-sm shrink-0" style={{ background: TIPO_COLORS[i % TIPO_COLORS.length] }} />
                          <span className="text-xs font-semibold text-slate-100 truncate">{c.bancoEmpresa}</span>
                        </div>
                        <span className="text-xs font-semibold text-white shrink-0">{fmt(c.total)}</span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400 leading-snug">
                        {c.carteirasLabel}
                        <span className="ml-2 text-slate-500">({c.titulos} títulos)</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
    </div>
  );

  if (inline) return open ? content : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl bg-[#020617] border-white/10 max-h-[90vh] overflow-y-auto">
        {content}
      </DialogContent>
    </Dialog>
  );
};

export default RecebimentosFiliaisModal;
