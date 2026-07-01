import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
  CartesianGrid,
} from "recharts";
import { FONTES_ORDER, FONTE_LABELS, type ProjecaoFonte } from "@/hooks/useK2CobProjecoes";

const MES_LABELS = [
  "Jan", "Fev", "Mar", "Abr", "Mai", "Jun",
  "Jul", "Ago", "Set", "Out", "Nov", "Dez",
];

interface MesTotais {
  ano: number;
  mes: number;
  label: string;
  projetado_cancel: number;
  real_cancel: number;
  projetado_retido: number;
  real_retido: number;
  breakdown: Record<ProjecaoFonte, {
    projetado_cancel: number; real_cancel: number;
    projetado_retido: number; real_retido: number;
  }>;
}

function lastMonths(n: number): { ano: number; mes: number }[] {
  const now = new Date();
  const out: { ano: number; mes: number }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    out.push({ ano: d.getFullYear(), mes: d.getMonth() + 1 });
  }
  return out;
}

export default function K2CobProjecoesHistoricoModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [loading, setLoading] = useState(false);
  const [dados, setDados] = useState<MesTotais[]>([]);
  const [selected, setSelected] = useState<string>("");

  useEffect(() => {
    if (!open) return;
    let cancel = false;
    (async () => {
      setLoading(true);
      const meses = lastMonths(12);

      const [storedRes, ...inadRes] = await Promise.all([
        supabase
          .from("k2cob_projecoes_mensais" as any)
          .select("ano, mes, fonte, projetado_cancel, projetado_retido, real_cancel, real_retido")
          .in("ano", Array.from(new Set(meses.map((m) => m.ano)))),
        ...meses.map((m) =>
          supabase.rpc("k2cob_projecao_inadimplencia" as any, { p_ano: m.ano, p_mes: m.mes })
        ),
      ]);

      if (cancel) return;

      const storedMap = new Map<string, any>();
      for (const r of ((storedRes.data as any[]) ?? [])) {
        storedMap.set(`${r.ano}-${r.mes}-${r.fonte}`, r);
      }

      const out: MesTotais[] = meses.map((m, i) => {
        const inad = ((inadRes[i]?.data as any[]) ?? [])[0] ?? {};
        const inadProj = Number(inad.proj_cancel ?? 0);
        const inadRealC = Number(inad.real_cancel ?? 0);
        const inadRealR = Number(inad.real_retido ?? 0);

        const breakdown = {} as MesTotais["breakdown"];
        let pc = 0, rc = 0, pr = 0, rr = 0;
        for (const fonte of FONTES_ORDER) {
          if (fonte === "inadimplencia") {
            breakdown[fonte] = {
              projetado_cancel: inadProj,
              real_cancel: inadRealC,
              projetado_retido: inadProj,
              real_retido: inadRealR,
            };
          } else {
            const s = storedMap.get(`${m.ano}-${m.mes}-${fonte}`) ?? {};
            breakdown[fonte] = {
              projetado_cancel: Number(s.projetado_cancel ?? 0),
              real_cancel: Number(s.real_cancel ?? 0),
              projetado_retido: Number(s.projetado_retido ?? 0),
              real_retido: Number(s.real_retido ?? 0),
            };
          }
          pc += breakdown[fonte].projetado_cancel;
          rc += breakdown[fonte].real_cancel;
          pr += breakdown[fonte].projetado_retido;
          rr += breakdown[fonte].real_retido;
        }
        return {
          ano: m.ano,
          mes: m.mes,
          label: `${MES_LABELS[m.mes - 1]}/${String(m.ano).slice(2)}`,
          projetado_cancel: pc,
          real_cancel: rc,
          projetado_retido: pr,
          real_retido: rr,
          breakdown,
        };
      });

      setDados(out);
      // padrão: mês anterior
      const prev = out[out.length - 2] ?? out[out.length - 1];
      setSelected(`${prev.ano}-${prev.mes}`);
      setLoading(false);
    })();
    return () => {
      cancel = true;
    };
  }, [open]);

  const mesSelecionado = useMemo(
    () => dados.find((d) => `${d.ano}-${d.mes}` === selected) ?? null,
    [dados, selected]
  );

  const chartTotais = dados.map((d) => ({
    label: d.label,
    "Projetado cancel.": d.projetado_cancel,
    "Cancelados": d.real_cancel,
    "Retidos": d.real_retido,
  }));

  const chartBreakdown = mesSelecionado
    ? FONTES_ORDER.map((fonte) => ({
        fonte: FONTE_LABELS[fonte],
        "Projetado": mesSelecionado.breakdown[fonte].projetado_cancel,
        "Cancelados": mesSelecionado.breakdown[fonte].real_cancel,
        "Retidos": mesSelecionado.breakdown[fonte].real_retido,
      }))
    : [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl bg-[#0a0f1d] border-white/10 text-white">
        <DialogHeader>
          <DialogTitle className="text-white">
            Histórico de projeções · Cancelamentos vs Retidos
          </DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="h-72 flex items-center justify-center text-white/60">Carregando…</div>
        ) : (
          <div className="space-y-6">
            <section>
              <h3 className="text-sm font-medium text-white/80 mb-2">Últimos 12 meses</h3>
              <div className="h-64 rounded-md bg-white/[0.02] border border-white/10 p-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartTotais}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10" />
                    <XAxis dataKey="label" stroke="#ffffff80" fontSize={11} />
                    <YAxis stroke="#ffffff80" fontSize={11} />
                    <Tooltip
                      contentStyle={{
                        background: "#0a0f1d",
                        border: "1px solid #ffffff20",
                        color: "#fff",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="Projetado cancel." fill="#64748b" />
                    <Bar dataKey="Cancelados" fill="#f43f5e" />
                    <Bar dataKey="Retidos" fill="#10b981" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-sm font-medium text-white/80">Detalhe por mês</h3>
                <select
                  value={selected}
                  onChange={(e) => setSelected(e.target.value)}
                  className="bg-[#0a0f1d] border border-white/20 rounded-md px-2 py-1 text-sm text-white"
                >
                  {dados.map((d) => (
                    <option key={`${d.ano}-${d.mes}`} value={`${d.ano}-${d.mes}`}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>

              {mesSelecionado && (
                <>
                  <div className="grid grid-cols-3 gap-2 mb-3 text-sm">
                    <KpiMini label="Projetado" value={mesSelecionado.projetado_cancel} tone="text-slate-300" />
                    <KpiMini label="Cancelados" value={mesSelecionado.real_cancel} tone="text-rose-300" />
                    <KpiMini label="Retidos" value={mesSelecionado.real_retido} tone="text-emerald-300" />
                  </div>
                  <div className="h-64 rounded-md bg-white/[0.02] border border-white/10 p-2">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartBreakdown}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10" />
                        <XAxis dataKey="fonte" stroke="#ffffff80" fontSize={11} />
                        <YAxis stroke="#ffffff80" fontSize={11} />
                        <Tooltip
                          contentStyle={{
                            background: "#0a0f1d",
                            border: "1px solid #ffffff20",
                            color: "#fff",
                          }}
                        />
                        <Legend wrapperStyle={{ fontSize: 11 }} />
                        <Bar dataKey="Projetado" fill="#64748b" />
                        <Bar dataKey="Cancelados" fill="#f43f5e" />
                        <Bar dataKey="Retidos" fill="#10b981" />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </>
              )}
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function KpiMini({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="rounded-md border border-white/10 bg-white/[0.02] px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-white/60">{label}</div>
      <div className={`text-lg font-semibold ${tone}`}>{value}</div>
    </div>
  );
}
