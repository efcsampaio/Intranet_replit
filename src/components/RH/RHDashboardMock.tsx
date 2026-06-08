import {
  Users, UserPlus, UserMinus, TrendingUp, TrendingDown,
  DollarSign, Clock, Wallet, AlertTriangle, CalendarDays,
  Activity, Briefcase,
} from "lucide-react";
import { KpiCard } from "@/components/crm/KpiCard";
import {
  ResponsiveContainer, AreaChart, Area, BarChart, Bar,
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  PieChart, Pie, Cell,
} from "recharts";
import { tooltipStyle } from "@/lib/theme";

// ---------- MOCK DATA (substituir por API Datamace) ----------
const headcountSerie = [
  { mes: "Jul", ativos: 142, admissoes: 6, demissoes: 3 },
  { mes: "Ago", ativos: 145, admissoes: 5, demissoes: 2 },
  { mes: "Set", ativos: 148, admissoes: 7, demissoes: 4 },
  { mes: "Out", ativos: 151, admissoes: 6, demissoes: 3 },
  { mes: "Nov", ativos: 153, admissoes: 4, demissoes: 2 },
  { mes: "Dez", ativos: 156, admissoes: 5, demissoes: 2 },
  { mes: "Jan", ativos: 158, admissoes: 4, demissoes: 2 },
  { mes: "Fev", ativos: 160, admissoes: 5, demissoes: 3 },
  { mes: "Mar", ativos: 162, admissoes: 6, demissoes: 4 },
  { mes: "Abr", ativos: 164, admissoes: 5, demissoes: 3 },
  { mes: "Mai", ativos: 166, admissoes: 4, demissoes: 2 },
  { mes: "Jun", ativos: 168, admissoes: 6, demissoes: 4 },
];

const turnoverSerie = headcountSerie.map((m) => ({
  mes: m.mes,
  voluntario: +(((m.demissoes * 0.6) / m.ativos) * 100).toFixed(2),
  involuntario: +(((m.demissoes * 0.4) / m.ativos) * 100).toFixed(2),
}));

const folhaSerie = [
  { mes: "Jul", salarios: 820000, encargos: 295000, beneficios: 78000 },
  { mes: "Ago", salarios: 835000, encargos: 300000, beneficios: 80000 },
  { mes: "Set", salarios: 848000, encargos: 305000, beneficios: 81500 },
  { mes: "Out", salarios: 862000, encargos: 310000, beneficios: 83000 },
  { mes: "Nov", salarios: 875000, encargos: 315000, beneficios: 84000 },
  { mes: "Dez", salarios: 1620000, encargos: 320000, beneficios: 85000 }, // 13º
  { mes: "Jan", salarios: 890000, encargos: 320000, beneficios: 86000 },
  { mes: "Fev", salarios: 902000, encargos: 324000, beneficios: 87000 },
  { mes: "Mar", salarios: 918000, encargos: 330000, beneficios: 88500 },
  { mes: "Abr", salarios: 930000, encargos: 334000, beneficios: 90000 },
  { mes: "Mai", salarios: 945000, encargos: 340000, beneficios: 91500 },
  { mes: "Jun", salarios: 960000, encargos: 345000, beneficios: 93000 },
];

const heBhSerie = [
  { mes: "Jul", he: 1240, bh: 320 },
  { mes: "Ago", he: 1180, bh: 280 },
  { mes: "Set", he: 1320, bh: 410 },
  { mes: "Out", he: 1450, bh: 380 },
  { mes: "Nov", he: 1280, bh: 250 },
  { mes: "Dez", he: 980, bh: 180 },
  { mes: "Jan", he: 1390, bh: 340 },
  { mes: "Fev", he: 1220, bh: 290 },
  { mes: "Mar", he: 1480, bh: 420 },
  { mes: "Abr", he: 1360, bh: 360 },
  { mes: "Mai", he: 1510, bh: 450 },
  { mes: "Jun", he: 1620, bh: 510 },
];

const headcountPorArea = [
  { area: "Comercial", qtd: 48 },
  { area: "Instalação", qtd: 42 },
  { area: "Suporte/NOC", qtd: 28 },
  { area: "Cobrança", qtd: 14 },
  { area: "Financeiro", qtd: 9 },
  { area: "TI", qtd: 8 },
  { area: "RH/Adm", qtd: 11 },
  { area: "Diretoria", qtd: 8 },
];

const motivosDesligamento = [
  { motivo: "Pedido demissão", valor: 18 },
  { motivo: "Sem justa causa", valor: 11 },
  { motivo: "Acordo", valor: 5 },
  { motivo: "Fim de contrato", valor: 3 },
  { motivo: "Justa causa", valor: 1 },
];

const COLORS = ["#22d3ee", "#a78bfa", "#34d399", "#fbbf24", "#fb7185"];

const alertas = [
  { tipo: "Férias vencidas", qtd: 7, severity: "danger" as const },
  { tipo: "NR a vencer (30 dias)", qtd: 12, severity: "warning" as const },
  { tipo: "Contrato experiência (vence 15d)", qtd: 4, severity: "warning" as const },
  { tipo: "Atestados longos ativos", qtd: 3, severity: "info" as const },
];

const fmtBRL = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

export default function RHDashboardMock() {
  const ativos = headcountSerie.at(-1)!.ativos;
  const admMes = headcountSerie.at(-1)!.admissoes;
  const demMes = headcountSerie.at(-1)!.demissoes;
  const turnoverMes = +(
    ((demMes / ativos) * 100) +
    0
  ).toFixed(2);
  const folhaMes = folhaSerie.at(-1)!;
  const custoTotal = folhaMes.salarios + folhaMes.encargos + folhaMes.beneficios;
  const heMes = heBhSerie.at(-1)!.he;
  const bhMes = heBhSerie.at(-1)!.bh;

  return (
    <div className="space-y-6">
      {/* Banner mock */}
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm text-amber-200 flex items-center gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0" />
        <span>
          <strong>Preview com dados fictícios.</strong> Aguardando entrega da API do Datamace para alimentar a dashboard com dados reais.
        </span>
      </div>

      {/* KPIs principais */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <KpiCard label="Headcount" value={ativos} icon={Users} tone="info" description="colaboradores ativos" />
        <KpiCard label="Admissões (mês)" value={admMes} icon={UserPlus} tone="success" />
        <KpiCard label="Demissões (mês)" value={demMes} icon={UserMinus} tone="danger" />
        <KpiCard label="Turnover (mês)" value={`${turnoverMes}%`} icon={Activity} tone="warning" />
        <KpiCard label="Custo total folha" value={fmtBRL(custoTotal)} icon={DollarSign} tone="highlight" description="salários + encargos + benefícios" />
        <KpiCard label="Folha líquida" value={fmtBRL(folhaMes.salarios)} icon={Wallet} tone="neutral" />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <KpiCard label="H.E. (horas)" value={heMes.toLocaleString("pt-BR")} icon={Clock} tone="warning" description="total horas extras no mês" extra={`Est. ${fmtBRL(heMes * 38)}`} />
        <KpiCard label="Banco de horas" value={bhMes.toLocaleString("pt-BR")} icon={Clock} tone="info" description="saldo positivo acumulado" extra={`Est. ${fmtBRL(bhMes * 38)}`} />
        <KpiCard label="Tempo médio casa" value="2,4 anos" icon={Briefcase} tone="neutral" />
        <KpiCard label="Absenteísmo" value="3,1%" icon={CalendarDays} tone="warning" />
      </div>

      {/* Gráficos linha 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Evolução de headcount" subtitle="últimos 12 meses">
          <ResponsiveContainer width="100%" height={300}>
            <AreaChart data={headcountSerie}>
              <defs>
                <linearGradient id="hcFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#22d3ee" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#22d3ee" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis dataKey="mes" tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip {...tooltipStyle} />
              <Area type="monotone" dataKey="ativos" stroke="#22d3ee" strokeWidth={2.4} fill="url(#hcFill)" />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Turnover mensal" subtitle="voluntário vs involuntário (%)">
          <ResponsiveContainer width="100%" height={300}>
            <LineChart data={turnoverSerie}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis dataKey="mes" tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip {...tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 12, color: "#94a3b8" }} />
              <Line type="monotone" dataKey="voluntario" name="Voluntário" stroke="#fbbf24" strokeWidth={2.4} dot={{ r: 3 }} />
              <Line type="monotone" dataKey="involuntario" name="Involuntário" stroke="#fb7185" strokeWidth={2.4} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Gráficos linha 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title="Evolução da folha" subtitle="salários · encargos · benefícios">
          <ResponsiveContainer width="100%" height={320}>
            <BarChart data={folhaSerie}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis dataKey="mes" tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false}
                tickFormatter={(v) => `${(v / 1000).toFixed(0)}k`} />
              <Tooltip {...tooltipStyle} formatter={(v: any) => fmtBRL(Number(v))} />
              <Legend wrapperStyle={{ fontSize: 12, color: "#94a3b8" }} />
              <Bar dataKey="salarios" name="Salários" stackId="a" fill="#22d3ee" radius={[0, 0, 0, 0]} />
              <Bar dataKey="encargos" name="Encargos" stackId="a" fill="#a78bfa" />
              <Bar dataKey="beneficios" name="Benefícios" stackId="a" fill="#34d399" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Horas Extras × Banco de Horas" subtitle="horas no mês">
          <ResponsiveContainer width="100%" height={320}>
            <BarChart data={heBhSerie}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
              <XAxis dataKey="mes" tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip {...tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 12, color: "#94a3b8" }} />
              <Bar dataKey="he" name="Horas Extras" fill="#fbbf24" radius={[6, 6, 0, 0]} />
              <Bar dataKey="bh" name="Banco de Horas" fill="#60a5fa" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Gráficos linha 3 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <ChartCard title="Headcount por área" className="lg:col-span-2">
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={headcountPorArea} layout="vertical" margin={{ left: 20 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.06)" horizontal={false} />
              <XAxis type="number" tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="area" tick={{ fill: "#cbd5e1", fontSize: 12 }} axisLine={false} tickLine={false} width={110} />
              <Tooltip {...tooltipStyle} />
              <Bar dataKey="qtd" fill="#22d3ee" radius={[0, 6, 6, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard title="Motivos de desligamento" subtitle="últimos 12 meses">
          <ResponsiveContainer width="100%" height={300}>
            <PieChart>
              <Pie data={motivosDesligamento} dataKey="valor" nameKey="motivo" outerRadius={100} innerRadius={55}>
                {motivosDesligamento.map((_, i) => (
                  <Cell key={i} fill={COLORS[i % COLORS.length]} stroke="rgba(15,23,42,0.6)" strokeWidth={2} />
                ))}
              </Pie>
              <Tooltip {...tooltipStyle} />
              <Legend wrapperStyle={{ fontSize: 11, color: "#94a3b8" }} />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Alertas */}
      <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-5">
        <div className="flex items-center gap-2 mb-4">
          <AlertTriangle className="h-5 w-5 text-amber-400" />
          <h3 className="text-base font-semibold text-white">Alertas trabalhistas</h3>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {alertas.map((a) => (
            <div
              key={a.tipo}
              className="rounded-xl border border-white/10 bg-white/[0.02] p-4 hover:border-k2-cyan/30 transition"
            >
              <div className="text-xs text-slate-400 mb-1">{a.tipo}</div>
              <div
                className={
                  a.severity === "danger"
                    ? "text-2xl font-bold text-destructive"
                    : a.severity === "warning"
                    ? "text-2xl font-bold text-amber-400"
                    : "text-2xl font-bold text-k2-blue-accent"
                }
              >
                {a.qtd}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function ChartCard({
  title, subtitle, children, className = "",
}: { title: string; subtitle?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl border border-white/10 bg-slate-900/60 p-5 ${className}`}>
      <div className="mb-4">
        <h3 className="text-base font-semibold text-white">{title}</h3>
        {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}
