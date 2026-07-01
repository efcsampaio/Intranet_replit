import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Loader2, Download, ChevronLeft, ChevronRight } from "lucide-react";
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

  const tooltipCursor = { fill: "rgba(148,163,184,0.08)" } as const;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl bg-[#0a0f1d] border-white/10 text-white max-h-[92vh] overflow-y-auto">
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
                      cursor={tooltipCursor}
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
                          cursor={tooltipCursor}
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

                  <BaseInadimplenciaSection
                    meses={dados}
                    initialAno={mesSelecionado.ano}
                    initialMes={mesSelecionado.mes}
                  />

                </>
              )}
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

type BaseRow = {
  ixc_contract_id: string;
  nome: string | null;
  dias_atraso_snapshot: number | null;
  dias_atraso_atual: number | null;
  status_atual: string | null;
  categoria: "cancelado" | "retido" | "em_aberto";
  data_cancelamento: string | null;
};

function BaseInadimplenciaSection({
  meses,
  initialAno,
  initialMes,
}: {
  meses: MesTotais[];
  initialAno: number;
  initialMes: number;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<BaseRow[]>([]);
  const [filtro, setFiltro] = useState<"todos" | "cancelado" | "retido" | "em_aberto">("todos");
  const [busca, setBusca] = useState("");
  const [ano, setAno] = useState(initialAno);
  const [mes, setMes] = useState(initialMes);
  const [page, setPage] = useState(1);
  const pageSize = 10;

  // Ao trocar o mês selecionado no topo, sincroniza
  useEffect(() => {
    setAno(initialAno);
    setMes(initialMes);
  }, [initialAno, initialMes]);

  useEffect(() => {
    if (!open) return;
    let cancel = false;
    (async () => {
      setLoading(true);
      setRows([]);
      const { data, error } = await supabase.rpc(
        "k2cob_projecao_inadimplencia_base_lista" as any,
        { p_ano: ano, p_mes: mes }
      );
      if (error) console.error("[base inadimplência]", error);
      if (cancel) return;
      if (!error && data) setRows(data as BaseRow[]);
      setLoading(false);
    })();
    return () => {
      cancel = true;
    };
  }, [open, ano, mes]);

  useEffect(() => {
    setPage(1);
  }, [filtro, busca, ano, mes]);

  const mesAtual = meses.find((m) => m.ano === ano && m.mes === mes);
  const projetado = mesAtual?.breakdown.inadimplencia.projetado_cancel ?? 0;
  const cancelados = mesAtual?.breakdown.inadimplencia.real_cancel ?? 0;
  const retidos = mesAtual?.breakdown.inadimplencia.real_retido ?? 0;

  const filtered = useMemo(() => {
    const q = busca.trim().toLowerCase();
    return rows.filter((r) => {
      if (filtro !== "todos" && r.categoria !== filtro) return false;
      if (q && !(r.nome ?? "").toLowerCase().includes(q) && !r.ixc_contract_id.includes(q)) return false;
      return true;
    });
  }, [rows, filtro, busca]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);

  const mesLabel = mesAtual?.label ?? `${MES_LABELS[mes - 1]}/${String(ano).slice(2)}`;

  function exportXlsx() {
    const data = filtered.map((r) => ({
      Contrato: r.ixc_contract_id,
      Cliente: r.nome ?? "",
      "Dias atraso (snap)": r.dias_atraso_snapshot ?? "",
      "Dias atraso (hoje)": r.dias_atraso_atual ?? "",
      Status:
        r.categoria === "retido"
          ? "Retido"
          : r.categoria === "cancelado"
            ? "Cancelado"
            : "Em aberto",
      "Data cancelamento": r.data_cancelamento ?? "",
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, `Base ${mesLabel}`);
    XLSX.writeFile(wb, `base_inadimplencia_${ano}-${String(mes).padStart(2, "0")}.xlsx`);
  }

  return (
    <div className="mt-4 rounded-md border border-white/10 bg-white/[0.02]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-3 py-2 text-sm text-white/80 hover:bg-white/[0.03]"
      >
        <span className="font-medium">Base de inadimplência do mês</span>
        <span className="text-xs text-white/60">
          Projetados: <b className="text-slate-200">{projetado}</b> · Cancelados:{" "}
          <b className="text-rose-300">{cancelados}</b> · Retidos:{" "}
          <b className="text-emerald-300">{retidos}</b> · {open ? "ocultar" : "ver"}
        </span>
      </button>

      {open && (
        <div className="p-3 border-t border-white/10 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={`${ano}-${mes}`}
              onChange={(e) => {
                const [a, m] = e.target.value.split("-").map(Number);
                setAno(a);
                setMes(m);
              }}
              className="bg-[#0a0f1d] border border-white/20 rounded-md px-2 py-1 text-sm text-white"
            >
              {meses.map((d) => (
                <option key={`${d.ano}-${d.mes}`} value={`${d.ano}-${d.mes}`}>
                  {d.label}
                </option>
              ))}
            </select>

            {(["todos", "em_aberto", "cancelado", "retido"] as const).map((f) => {
              const active = filtro === f;
              return (
                <Button
                  key={f}
                  size="sm"
                  variant="outline"
                  onClick={() => setFiltro(f)}
                  className={
                    active
                      ? "h-7 text-xs bg-cyan-500/20 border-cyan-400/60 text-cyan-100 hover:bg-cyan-500/30 hover:text-white"
                      : "h-7 text-xs bg-white/[0.03] border-white/15 text-white/70 hover:bg-white/[0.08] hover:text-white"
                  }
                >
                  {f === "todos"
                    ? "Todos"
                    : f === "em_aberto"
                      ? "Em aberto"
                      : f === "cancelado"
                        ? "Cancelados"
                        : "Retidos"}
                </Button>
              );
            })}
            <input
              placeholder="Buscar por nome ou contrato…"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              className="flex-1 min-w-[200px] bg-[#0a0f1d] border border-white/20 rounded-md px-2 py-1 text-sm text-white placeholder:text-white/40"
            />
            <Button
              size="sm"
              variant="outline"
              onClick={exportXlsx}
              disabled={filtered.length === 0}
              className="h-7 text-xs bg-emerald-500/15 border-emerald-400/50 text-emerald-100 hover:bg-emerald-500/25 hover:text-white"
            >
              <Download className="h-3 w-3 mr-1" /> Excel
            </Button>
          </div>

          {loading ? (
            <div className="h-24 flex items-center justify-center text-white/60">
              <Loader2 className="h-4 w-4 animate-spin mr-2" /> Carregando base…
            </div>
          ) : (
            <>
              <div className="rounded border border-white/10 overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-white/[0.04] text-white/70">
                    <tr>
                      <th className="text-left px-2 py-1.5">Contrato</th>
                      <th className="text-left px-2 py-1.5">Cliente</th>
                      <th className="text-right px-2 py-1.5">Dias atraso (snap)</th>
                      <th className="text-right px-2 py-1.5">Dias atraso (hoje)</th>
                      <th className="text-left px-2 py-1.5">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((r) => (
                      <tr key={r.ixc_contract_id} className="border-t border-white/5 hover:bg-white/[0.03]">
                        <td className="px-2 py-1.5 text-white/70">{r.ixc_contract_id}</td>
                        <td className="px-2 py-1.5 text-white/90">{r.nome ?? "—"}</td>
                        <td className="px-2 py-1.5 text-right text-white/70">
                          {r.dias_atraso_snapshot ?? "—"}
                        </td>
                        <td className="px-2 py-1.5 text-right text-white/70">
                          {r.dias_atraso_atual ?? "—"}
                        </td>
                        <td className="px-2 py-1.5">
                          <span
                            className={
                              r.categoria === "retido"
                                ? "text-emerald-300"
                                : r.categoria === "cancelado"
                                  ? "text-rose-300"
                                  : "text-slate-300"
                            }
                          >
                            {r.categoria === "retido"
                              ? "Retido"
                              : r.categoria === "cancelado"
                                ? "Cancelado"
                                : "Em aberto"}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {pageRows.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-2 py-6 text-center text-white/50">
                          Nenhum contrato encontrado.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between text-xs text-white/60">
                <span>
                  {filtered.length === 0
                    ? "0 registros"
                    : `Mostrando ${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filtered.length)} de ${filtered.length}`}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={page <= 1}
                    className="h-7 w-7 p-0 bg-white/[0.03] border-white/15 text-white/70 hover:bg-white/[0.08] hover:text-white"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </Button>
                  <span className="px-2">
                    {page} / {totalPages}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    disabled={page >= totalPages}
                    className="h-7 w-7 p-0 bg-white/[0.03] border-white/15 text-white/70 hover:bg-white/[0.08] hover:text-white"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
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
