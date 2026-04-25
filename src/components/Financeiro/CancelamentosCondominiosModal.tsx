import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { CancelamentoCondominioAgg } from "@/hooks/useCancelamentosMes";
import { useIsMobile } from "@/hooks/use-mobile";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  count: number;
  totalValor: number;
  ticketMedio: number;
  porCondominio: CancelamentoCondominioAgg[];
  loading?: boolean;
}

const fmt = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const truncate = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

const CancelamentosCondominiosModal = ({
  open,
  onOpenChange,
  count,
  totalValor,
  ticketMedio,
  porCondominio,
  loading,
}: Props) => {
  const isMobile = useIsMobile();
  const data = porCondominio.slice(0, 12).map((item, index) => ({
    ...item,
    rank: index + 1,
    rankLabel: `${index + 1}`,
    ticketMedio: item.contratos > 0 ? item.totalValor / item.contratos : 0,
  }));
  const chartHeight = Math.max(isMobile ? 360 : 320, data.length * (isMobile ? 38 : 34));
  const yAxisWidth = isMobile ? 28 : 170;
  const yAxisMaxChars = isMobile ? 14 : 26;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] max-w-3xl bg-[#020617] border-white/10 max-h-[90vh] overflow-y-auto p-4 sm:p-6">
        <DialogHeader>
          <DialogTitle>Cancelamentos por condomínio</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
              <span className="text-[10px] uppercase tracking-wide text-slate-400">Cancelamentos</span>
              <p className="mt-1 text-2xl font-bold text-orange-400">{loading ? "…" : count.toLocaleString("pt-BR")}</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
              <span className="text-[10px] uppercase tracking-wide text-slate-400">Valor total</span>
              <p className="mt-1 text-xl font-bold text-rose-400">{loading ? "…" : fmt(totalValor)}</p>
            </div>
            <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
              <span className="text-[10px] uppercase tracking-wide text-slate-400">Ticket médio</span>
              <p className="mt-1 text-xl font-bold text-cyan-400">{loading ? "…" : fmt(ticketMedio)}</p>
            </div>
          </div>

          <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-sm font-bold uppercase tracking-wider text-white">Top condomínios</h3>
              <span className="text-xs text-slate-400">por quantidade de cancelamentos</span>
            </div>
            <div className="w-full overflow-hidden" style={{ height: chartHeight }}>
              {loading ? (
                <div className="flex h-full items-center justify-center text-sm text-slate-400">Carregando…</div>
              ) : data.length === 0 ? (
                <div className="flex h-full items-center justify-center text-sm text-slate-400">Sem dados de condomínio no período.</div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data} layout="vertical" margin={{ left: 0, right: isMobile ? 38 : 48, top: 8, bottom: 8 }} barCategoryGap={isMobile ? 10 : 8}>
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
                    <Tooltip
                      cursor={{ fill: "rgba(255,255,255,0.04)" }}
                      contentStyle={{ background: "#0b1220", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8, color: "#e2e8f0" }}
                      formatter={(value: number, name: string, item: any) => {
                        if (name === "Cancelamentos") {
                          return [`${value.toLocaleString("pt-BR")} contratos`, name];
                        }
                        return [fmt(item?.payload?.totalValor ?? 0), "Valor total"];
                      }}
                    />
                    <Bar dataKey="contratos" name="Cancelamentos" fill="#fb923c" radius={[0, 6, 6, 0]}>
                      <LabelList
                        dataKey="contratos"
                        position="right"
                        formatter={(v: number) => v.toLocaleString("pt-BR")}
                        style={{ fill: "#e2e8f0", fontSize: 11, fontWeight: 700 }}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
            {!loading && isMobile && data.length > 0 && (
              <div className="mt-3 grid grid-cols-1 gap-1.5 text-[11px] text-slate-400">
                {data.map((item) => (
                  <div key={`${item.rank}-${item.condominio}`} className="flex min-w-0 items-start gap-2">
                    <span className="shrink-0 font-bold text-orange-400">{item.rank}.</span>
                    <span className="min-w-0 break-words leading-snug">{item.condominio}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default CancelamentosCondominiosModal;