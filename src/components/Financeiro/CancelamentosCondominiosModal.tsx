import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { CancelamentoCondominioAgg } from "@/hooks/useCancelamentosMes";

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

const CancelamentosCondominiosModal = ({
  open,
  onOpenChange,
  count,
  totalValor,
  ticketMedio,
  porCondominio,
  loading,
}: Props) => {
  const data = porCondominio.slice(0, 12).map((item) => ({
    ...item,
    ticketMedio: item.contratos > 0 ? item.totalValor / item.contratos : 0,
  }));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl bg-[#020617] border-white/10 max-h-[90vh] overflow-y-auto">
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
            <div className="h-80 w-full">
              {loading ? (
                <div className="flex h-full items-center justify-center text-sm text-slate-400">Carregando…</div>
              ) : data.length === 0 ? (
                <div className="flex h-full items-center justify-center text-sm text-slate-400">Sem dados de condomínio no período.</div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data} layout="vertical" margin={{ left: 12, right: 42, top: 6, bottom: 6 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis type="number" stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                    <YAxis type="category" dataKey="condominio" width={150} stroke="#94a3b8" fontSize={10} interval={0} />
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
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default CancelamentosCondominiosModal;