import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { CancelamentoClienteDetalhe, CancelamentoCondominioAgg } from "@/hooks/useCancelamentosMes";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Users } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import devlem1 from "@/services/devlem1";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  inline?: boolean;
  count: number;
  totalValor: number;
  ticketMedio: number;
  porCondominio: CancelamentoCondominioAgg[];
  cancelados?: CancelamentoClienteDetalhe[];
  comparativoEntradasPorCondominio?: Array<{ nome: string; qtd: number }>;
  loading?: boolean;
  loadingComparativo?: boolean;
}

const fmt = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const truncate = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);
const normalizeName = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
const isCondominioValido = (value: string) => {
  const normalized = normalizeName(value);
  return Boolean(normalized && normalized !== "0" && normalized !== "nao informado" && normalized !== "sem condominio");
};
const isClienteFallback = (value: string) => /^cliente #\d+$/i.test(value.trim());

const fetchClienteNome = async (idCliente: string) => {
  const data = await devlem1.clientes({ qtype: "id", query: idCliente, rp: 1, sortname: "id", sortorder: "asc" });
  const cliente = data.registros?.find((item) => String(item.id ?? "").trim() === idCliente) ?? data.registros?.[0];
  return String(cliente?.razao ?? cliente?.razao_social ?? cliente?.nome ?? cliente?.fantasia ?? cliente?.cliente ?? "").trim();
};

const CancelamentosTooltip = ({ active, payload }: any) => {
  if (!active || !payload?.length) return null;

  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="min-w-52 rounded-lg border border-white/10 bg-slate-950/95 p-3 text-sm text-slate-200 shadow-2xl backdrop-blur">
      <p className="mb-2 max-w-64 truncate font-semibold text-white">{item.condominio}</p>
      <div className="space-y-1.5">
        {payload.map((entry: any) => (
          <div key={entry.name} className="flex items-center justify-between gap-4">
            <span className="text-slate-400">{entry.name}</span>
            <span className="font-bold text-slate-100">
              {entry.name === "Saldo da base" && entry.value > 0 ? "+" : ""}
              {Number(entry.value ?? 0).toLocaleString("pt-BR")} contratos
            </span>
          </div>
        ))}
        <div className="mt-2 border-t border-white/10 pt-2">
          <div className="flex items-center justify-between gap-4">
            <span className="text-cyan-200">Ticket médio cancelado</span>
            <span className="font-bold text-cyan-300">{fmt(Number(item.ticketMedio ?? 0))}</span>
          </div>
        </div>
      </div>
    </div>
  );
};

const CancelamentosCondominiosModal = ({
  open,
  onOpenChange,
  inline = false,
  count,
  totalValor,
  ticketMedio,
  porCondominio,
  cancelados = [],
  comparativoEntradasPorCondominio = [],
  loading,
  loadingComparativo,
}: Props) => {
  const isMobile = useIsMobile();
  const [showComparativo, setShowComparativo] = useState(false);
  const [clientesOpen, setClientesOpen] = useState(false);
  const [clientesPage, setClientesPage] = useState(1);
  const entradasMap = useMemo(() => {
    const map = new Map<string, number>();
    comparativoEntradasPorCondominio.forEach((item) => {
      map.set(normalizeName(item.nome), Number(item.qtd ?? 0));
    });
    return map;
  }, [comparativoEntradasPorCondominio]);
  const data = porCondominio.filter((item) => isCondominioValido(item.condominio)).slice(0, 12).map((item, index) => ({
    ...item,
    entradas: entradasMap.get(normalizeName(item.condominio)) ?? 0,
    saldo: (entradasMap.get(normalizeName(item.condominio)) ?? 0) - item.contratos,
    rank: index + 1,
    rankLabel: `${index + 1}`,
    ticketMedio: item.contratos > 0 ? item.totalValor / item.contratos : 0,
  }));
  const totalTop12Cancelamentos = data.reduce((total, item) => total + Number(item.contratos ?? 0), 0);
  const chartHeight = Math.max(isMobile ? 360 : 320, data.length * (isMobile ? 38 : 34));
  const yAxisWidth = isMobile ? 28 : 170;
  const yAxisMaxChars = isMobile ? 14 : 26;
  const clientesPageSize = 8;
  const clientesTotalPages = Math.max(1, Math.ceil(cancelados.length / clientesPageSize));
  const clientesPaginaAtual = Math.min(clientesPage, clientesTotalPages);
  const clientesPaginados = cancelados.slice((clientesPaginaAtual - 1) * clientesPageSize, clientesPaginaAtual * clientesPageSize);
  const idsClientesPagina = clientesPaginados
    .filter((cliente) => cliente.idCliente && isClienteFallback(cliente.nome))
    .map((cliente) => String(cliente.idCliente));
  const { data: nomesClientes = {}, isFetching: loadingNomesClientes } = useQuery({
    queryKey: ["cancelamentos-clientes-nomes", idsClientesPagina],
    enabled: clientesOpen && idsClientesPagina.length > 0,
    queryFn: async () => {
      const entries = await Promise.all(idsClientesPagina.map(async (id) => [id, await fetchClienteNome(id)] as const));
      return Object.fromEntries(entries.filter(([, nome]) => Boolean(nome)));
    },
    staleTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
  });

  const content = (
    <div className={inline ? "mt-5 border-t border-white/10 pt-4 animate-fade-in" : "space-y-4"}>
      {!inline && (
        <DialogHeader>
          <DialogTitle>Cancelamentos por condomínio</DialogTitle>
        </DialogHeader>
      )}

        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
              <span className="text-[10px] uppercase tracking-wide text-slate-400">Cancelamentos</span>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                <p className="text-2xl font-bold text-orange-400">{loading ? "…" : count.toLocaleString("pt-BR")}</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setClientesOpen(true)}
                  disabled={loading || cancelados.length === 0}
                  className="h-8 border-orange-500/30 bg-orange-500/10 px-2.5 text-xs text-orange-200 hover:bg-orange-500/20"
                >
                  <Users className="mr-1.5 h-3.5 w-3.5" />
                  Relação
                </Button>
              </div>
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
            <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-bold uppercase tracking-wider text-white">Top condomínios</h3>
                <span className="text-xs text-slate-400">por quantidade de cancelamentos</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="rounded-md border border-orange-500/20 bg-orange-500/10 px-2.5 py-1 text-xs font-semibold text-orange-200">
                  Top 12: {loading ? "…" : totalTop12Cancelamentos.toLocaleString("pt-BR")} cancelamentos
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={showComparativo ? "default" : "outline"}
                  onClick={() => setShowComparativo((v) => !v)}
                  className="h-8 border-cyan-500/30 bg-cyan-500/10 px-3 text-xs text-cyan-200 hover:bg-cyan-500/20"
                >
                  {loadingComparativo && showComparativo ? "Carregando…" : "Comparativo"}
                </Button>
              </div>
            </div>
            <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2 text-xs text-slate-300">
              <span className="font-semibold text-slate-200">Legenda:</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-orange-400" /> Cancelamentos
              </span>
              {showComparativo && (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-cyan-400" /> Entradas
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" /> Saldo positivo
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-rose-400" /> Saldo negativo
                  </span>
                </>
              )}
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
                    <Tooltip cursor={{ fill: "rgba(255,255,255,0.04)" }} content={<CancelamentosTooltip />} />
                    <Bar dataKey="contratos" name="Cancelamentos" fill="#fb923c" radius={[0, 6, 6, 0]}>
                      <LabelList
                        dataKey="contratos"
                        position="right"
                        formatter={(v: number) => v.toLocaleString("pt-BR")}
                        style={{ fill: "#e2e8f0", fontSize: 11, fontWeight: 700 }}
                      />
                    </Bar>
                    {showComparativo && (
                      <>
                      <Bar dataKey="entradas" name="Entradas" fill="#22d3ee" radius={[0, 6, 6, 0]}>
                        <LabelList
                          dataKey="entradas"
                          position="right"
                          formatter={(v: number) => v.toLocaleString("pt-BR")}
                          style={{ fill: "#e2e8f0", fontSize: 11, fontWeight: 700 }}
                        />
                      </Bar>
                      <Bar dataKey="saldo" name="Saldo da base" fill="#34d399" radius={[0, 6, 6, 0]}>
                        {data.map((item) => (
                          <Cell key={`saldo-${item.rank}-${item.condominio}`} fill={item.saldo >= 0 ? "#34d399" : "#fb7185"} />
                        ))}
                        <LabelList
                          dataKey="saldo"
                          position="right"
                          formatter={(v: number) => (v > 0 ? `+${v.toLocaleString("pt-BR")}` : v.toLocaleString("pt-BR"))}
                          style={{ fill: "#e2e8f0", fontSize: 11, fontWeight: 700 }}
                        />
                      </Bar>
                      </>
                    )}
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
        <Dialog open={clientesOpen} onOpenChange={setClientesOpen}>
          <DialogContent className="w-[calc(100vw-1rem)] max-w-5xl border-white/10 bg-[#020617] p-4 text-slate-100 sm:p-6">
            <DialogHeader>
              <DialogTitle>Usuários cancelados</DialogTitle>
            </DialogHeader>
            <div className="overflow-hidden rounded-lg border border-white/10">
              <div className="hidden grid-cols-[1.2fr_1fr_1fr_140px] gap-3 border-b border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-semibold uppercase tracking-wide text-slate-400 md:grid">
                <span>Nome</span>
                <span>Plano</span>
                <span>Condomínio</span>
                <span className="text-right">Mensalidade</span>
              </div>
              <div className="max-h-[56vh] overflow-y-auto">
                {clientesPaginados.map((cliente) => (
                  <div key={cliente.id} className="grid gap-2 border-b border-white/5 px-3 py-3 text-sm last:border-0 md:grid-cols-[1.2fr_1fr_1fr_140px] md:gap-3">
                    <div className="min-w-0 font-semibold text-slate-100 md:font-medium">
                      <span className="md:hidden text-[10px] uppercase tracking-wide text-slate-500">Nome · </span>
                      <span className="break-words">{nomesClientes[String(cliente.idCliente)] || (loadingNomesClientes && isClienteFallback(cliente.nome) ? "Carregando nome…" : cliente.nome)}</span>
                    </div>
                    <div className="min-w-0 text-slate-300">
                      <span className="md:hidden text-[10px] uppercase tracking-wide text-slate-500">Plano · </span>
                      <span className="break-words">{cliente.plano}</span>
                    </div>
                    <div className="min-w-0 text-slate-300">
                      <span className="md:hidden text-[10px] uppercase tracking-wide text-slate-500">Condomínio · </span>
                      <span className="break-words">{cliente.condominio}</span>
                    </div>
                    <div className="font-bold text-cyan-300 md:text-right">{fmt(Number(cliente.mensalidade ?? 0))}</div>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-xs text-slate-400">
                Página {clientesPaginaAtual} de {clientesTotalPages} · {cancelados.length.toLocaleString("pt-BR")} usuários
              </span>
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="outline" onClick={() => setClientesPage((p) => Math.max(1, p - 1))} disabled={clientesPaginaAtual <= 1} className="border-white/10 bg-white/[0.03]">
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => setClientesPage((p) => Math.min(clientesTotalPages, p + 1))} disabled={clientesPaginaAtual >= clientesTotalPages} className="border-white/10 bg-white/[0.03]">
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
    </div>
  );

  if (inline) return open ? content : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-1rem)] max-w-3xl bg-[#020617] border-white/10 max-h-[90vh] overflow-y-auto p-4 sm:p-6">
        {content}
      </DialogContent>
    </Dialog>
  );
};

export default CancelamentosCondominiosModal;