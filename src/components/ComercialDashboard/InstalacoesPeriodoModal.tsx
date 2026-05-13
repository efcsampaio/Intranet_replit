import { useMemo, useState } from "react";
import { BarChart3, TrendingUp, Users } from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LabelList,
} from "recharts";
import type { IxcContrato } from "@/hooks/useComercialDashboard";
import ModalCloseButton from "@/components/ModalCloseButton";

type IxcContratoComCond = IxcContrato & {
  condominio?: string | null;
  condominio_real?: string | null;
  cliente_nome?: string | null;
  plano_nome?: string | null;
  plano_valor?: number | null;
};

interface InstalacoesPeriodoModalProps {
  isOpen: boolean;
  onClose: () => void;
  inline?: boolean;
  startDate: string;
  endDate: string;
  instalacoes: IxcContratoComCond[];
  meta?: number;
}

const fmtBr = (iso: string) => {
  const [y, m, d] = iso.substring(0, 10).split("-");
  return `${d}/${m}/${y}`;
};

const fmtMoney = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const todayIso = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

const InstalacoesPeriodoModal = ({
  isOpen,
  onClose,
  inline = false,
  startDate,
  endDate,
  instalacoes,
  meta = 0,
}: InstalacoesPeriodoModalProps) => {
  const [diaSelecionado, setDiaSelecionado] = useState<string | null>(null);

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

  // Instalações do dia selecionado
  const instalacoesDoDia = useMemo(() => {
    if (!diaSelecionado) return [];
    return instalacoes.filter(
      (c) => String(c.data_ativacao ?? "").substring(0, 10) === diaSelecionado,
    );
  }, [instalacoes, diaSelecionado]);

  const totalValorDia = useMemo(
    () => instalacoesDoDia.reduce((s, c) => s + Number(c.plano_valor ?? 0), 0),
    [instalacoesDoDia],
  );

  const ticketMedioDia = useMemo(
    () => (instalacoesDoDia.length === 0 ? 0 : totalValorDia / instalacoesDoDia.length),
    [instalacoesDoDia, totalValorDia],
  );

  if (!isOpen) return null;

  const projecaoFinal = totalRealizado + totalProjecao;
  const atinge = meta > 0 && projecaoFinal + totalGap >= meta && totalGap === 0;

  return (
    <div
      className={inline ? "mt-5 border-t border-white/10 pt-4" : "fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm"}
      onClick={inline ? undefined : onClose}
    >
      <div
        className={inline ? "w-full animate-fade-in" : "w-full max-w-5xl max-h-[90vh] overflow-y-auto rounded-2xl bg-slate-900/95 border border-white/10 p-6 shadow-2xl animate-fade-in mx-4"}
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
          {!inline && <ModalCloseButton onClick={onClose} />}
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
          <p className="text-[11px] text-slate-500 mb-2">
            💡 Clique em uma barra (Realizado) para ver os clientes, planos e mensalidades do dia.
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
                  fill="#14b8a6"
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

      </div>

      {/* Sub-modal: detalhes do dia */}
      {diaSelecionado && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm"
          onClick={() => setDiaSelecionado(null)}
        >
          <div
            className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl bg-slate-900/95 border border-white/10 p-6 shadow-2xl animate-fade-in mx-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="text-lg font-semibold text-slate-100">
                  Instalações em {fmtBr(diaSelecionado)}
                </h3>
                <p className="text-sm text-slate-400 mt-1">
                  {instalacoesDoDia.length} instalaç{instalacoesDoDia.length !== 1 ? "ões" : "ão"} realizada{instalacoesDoDia.length !== 1 ? "s" : ""} no dia
                </p>
              </div>
              <ModalCloseButton onClick={() => setDiaSelecionado(null)} />
            </div>

            <div className="rounded-xl bg-slate-800/50 border border-white/5 p-4">
              <div className="flex items-center gap-2 mb-3">
                <Users className="h-4 w-4 text-teal-400" />
                <h4 className="text-sm font-semibold text-slate-200">
                  Clientes, planos e mensalidades
                </h4>
              </div>
              <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-slate-900/95 backdrop-blur">
                    <tr className="text-left text-slate-400 border-b border-white/5">
                      <th className="py-2 px-2 font-medium">Cliente</th>
                      <th className="py-2 px-2 font-medium">Plano</th>
                      <th className="py-2 px-2 font-medium text-right">Mensalidade</th>
                    </tr>
                  </thead>
                  <tbody>
                    {instalacoesDoDia.map((c, i) => {
                      const nome = String(c.cliente_nome ?? "—");
                      const plano = String(c.plano_nome ?? c.contrato ?? "—");
                      const valor = Number(c.plano_valor ?? 0);
                      return (
                        <tr key={c.id ?? i} className="border-b border-white/5 hover:bg-white/5">
                          <td className="py-2 px-2 text-slate-200">{nome}</td>
                          <td className="py-2 px-2 text-slate-300">{plano}</td>
                          <td className="py-2 px-2 text-right text-teal-300 font-medium">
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
                      <td className="py-2 px-2 text-right text-teal-300 font-bold">
                        {fmtMoney(totalValorDia)}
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
          </div>
        </div>
      )}
    </div>
  );
};

export default InstalacoesPeriodoModal;
