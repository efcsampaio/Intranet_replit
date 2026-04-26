import { useState, useEffect } from "react";
import { ChevronDown, DollarSign, UserMinus, Pencil, Users, Receipt } from "lucide-react";
import { glassCardClass, cardLabelClass, cardDescClass } from "@/lib/theme";
import { useAuth } from "@/contexts/AuthContext";
import { useProjecaoFaturamento, useUpsertProjecaoFaturamento } from "@/hooks/useProjecaoFaturamento";
import { useRecebimentosMes } from "@/hooks/useRecebimentosMes";
import { useGastosMes } from "@/hooks/useGastosMes";
import { format, startOfMonth, endOfMonth } from "date-fns";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import RecebimentosFiliaisModal from "./RecebimentosFiliaisModal";
import CancelamentosCondominiosModal from "./CancelamentosCondominiosModal";
import type { CancelamentosMesData } from "@/hooks/useCancelamentosMes";
import { useComercialDashboard } from "@/hooks/useComercialDashboard";
import { z } from "zod";
import ModalHint from "@/components/ModalHint";

interface Props {
  cancelamentosAtual?: number | CancelamentosMesData;
  loadingCancelamentos: boolean;
}

const tetoGastosSchema = z.number().min(1, "Informe um teto de gastos maior que zero").max(999999999, "Valor muito alto");
const tetoCancelamentosSchema = z.number().min(1, "Informe um teto de cancelamentos maior que zero").max(999999, "Valor muito alto");
const normalizeCondominio = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
const isCondominioValido = (value: string) => {
  const normalized = normalizeCondominio(value);
  return Boolean(normalized && normalized !== "0" && normalized !== "nao informado" && normalized !== "sem condominio");
};
const getNomeCondominioEntrada = (item: Record<string, unknown>) => {
  const real = String(item.condominio_real ?? "").trim();
  const fallback = String(item.condominio ?? "").trim();
  return real || (isCondominioValido(fallback) ? fallback : "");
};

const KpisFinanceiroCards = ({ cancelamentosAtual, loadingCancelamentos }: Props) => {
  const { user } = useAuth();
  const canEdit = user?.role === "admin" || user?.role === "financeiro";
  const role = user?.role ?? null;
  const currentUserId = user?.ixcFuncionarioId ?? null;
  const cancelamentosData: CancelamentosMesData = !cancelamentosAtual || typeof cancelamentosAtual === "number"
    ? { count: typeof cancelamentosAtual === "number" ? cancelamentosAtual : 0, totalValor: 0, ticketMedio: 0, porCondominio: [] }
    : cancelamentosAtual;
  const cancelamentosCount = Number(cancelamentosData.count ?? 0);

  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth() + 1;
  const startDate = format(startOfMonth(today), "yyyy-MM-dd");
  const endDate = format(endOfMonth(today), "yyyy-MM-dd");

  const { data: projecaoRow } = useProjecaoFaturamento(year, month);
  const upsertProjecao = useUpsertProjecaoFaturamento();
  const projF1 = Number((projecaoRow as any)?.projecao_filial_1 ?? 0);
  const projF9 = Number((projecaoRow as any)?.projecao_filial_9 ?? 0);
  const projF10 = Number((projecaoRow as any)?.projecao_filial_10 ?? 0);
  const somaFiliais = projF1 + projF9 + projF10;
  const projecao = somaFiliais > 0 ? somaFiliais : Number(projecaoRow?.projecao_faturamento ?? 0);
  const projecaoPorFilial = { "1": projF1, "9": projF9, "10": projF10 };

  const { data: recebimentos, isLoading: loadingRecebimentos } = useRecebimentosMes({
    startDate,
    endDate,
  });
  const faturamento = recebimentos?.totalRecebido ?? 0;
  const clientes = recebimentos?.clientes ?? 0;
  const titulosRecebidos = recebimentos?.titulosRecebidos ?? 0;
  const porFilial = recebimentos?.porFilial ?? [];
  const porTipoRecebimento = recebimentos?.porTipoRecebimento ?? [];
  const porContaBancaria = recebimentos?.porContaBancaria ?? [];
  const [filiaisOpen, setFiliaisOpen] = useState(false);
  const [cancelamentosDetalhesOpen, setCancelamentosDetalhesOpen] = useState(false);

  const { data: gastosMes, isLoading: loadingGastos } = useGastosMes({ startDate, endDate: format(today, "yyyy-MM-dd") });
  const comercialDashboard = useComercialDashboard({
    startDate,
    endDate: format(today, "yyyy-MM-dd"),
    rankingStartDate: startDate,
    rankingEndDate: format(today, "yyyy-MM-dd"),
    currentUserId,
    role,
  });
  const topCondominiosCancelamento = cancelamentosData.porCondominio
    .filter((item) => isCondominioValido(item.condominio))
    .slice(0, 12)
    .map((item) => item.condominio);
  const entradasPorCondominioMap = new Map<string, number>();
  (((comercialDashboard.data as any)?.instaladasAguardandoLista ?? []) as Array<Record<string, unknown>>).forEach((item) => {
    const nome = getNomeCondominioEntrada(item);
    if (!nome) return;
    const chave = normalizeCondominio(nome);
    entradasPorCondominioMap.set(chave, (entradasPorCondominioMap.get(chave) ?? 0) + 1);
  });
  const comparativoEntradas = topCondominiosCancelamento.map((nome) => ({
    nome,
    qtd: entradasPorCondominioMap.get(normalizeCondominio(nome)) ?? 0,
  }));

  const pct = projecao > 0 ? Math.min(100, (faturamento / projecao) * 100) : 0;

  const projecaoGastos = Number((projecaoRow as any)?.projecao_gastos ?? 1300000);
  const gastosAtuais = gastosMes?.totalPago ?? 0;
  const pctGastos = projecaoGastos > 0 ? Math.min(100, (gastosAtuais / projecaoGastos) * 100) : 0;
  const fmt = (v: number) => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  const gastosBarColor = pctGastos >= 90 ? "bg-rose-400" : pctGastos >= 75 ? "bg-amber-400" : "bg-emerald-400";
  const gastosTextColor = pctGastos >= 90 ? "text-rose-400" : pctGastos >= 75 ? "text-amber-400" : "text-emerald-400";
  const gastosGlow =
    pctGastos >= 90
      ? "drop-shadow-[0_0_12px_rgba(251,113,133,0.35)]"
      : pctGastos >= 75
      ? "drop-shadow-[0_0_12px_rgba(251,191,36,0.35)]"
      : "drop-shadow-[0_0_12px_rgba(52,211,153,0.35)]";

  const projecaoCanc = Number((projecaoRow as any)?.projecao_cancelamentos ?? 500);
  const pctCanc = projecaoCanc > 0 ? Math.min(100, (cancelamentosCount / projecaoCanc) * 100) : 0;
  const cancBar = pctCanc >= 90 ? "bg-rose-400" : pctCanc >= 75 ? "bg-amber-400" : "bg-emerald-400";
  const cancText = pctCanc >= 90 ? "text-rose-400" : pctCanc >= 75 ? "text-amber-400" : "text-emerald-400";
  const cancGlow =
    pctCanc >= 90
      ? "drop-shadow-[0_0_12px_rgba(251,113,133,0.35)]"
      : pctCanc >= 75
      ? "drop-shadow-[0_0_12px_rgba(251,191,36,0.35)]"
      : "drop-shadow-[0_0_12px_rgba(52,211,153,0.35)]";

  const [modalOpen, setModalOpen] = useState(false);
  const [val1, setVal1] = useState("");
  const [val9, setVal9] = useState("");
  const [val10, setVal10] = useState("");
  const [gastosOpen, setGastosOpen] = useState(false);
  const [cancelamentosOpen, setCancelamentosOpen] = useState(false);
  const [valGastos, setValGastos] = useState("");
  const [valCancelamentos, setValCancelamentos] = useState("");
  const gastosAlert = pctGastos >= 90;
  const cancAlert = pctCanc >= 90;

  useEffect(() => {
    if (modalOpen) {
      setVal1(projF1 > 0 ? String(projF1) : "");
      setVal9(projF9 > 0 ? String(projF9) : "");
      setVal10(projF10 > 0 ? String(projF10) : "");
    }
  }, [modalOpen, projF1, projF9, projF10]);

  useEffect(() => {
    if (gastosOpen) {
      setValGastos(projecaoGastos > 0 ? String(projecaoGastos) : "");
    }
  }, [gastosOpen, projecaoGastos]);

  useEffect(() => {
    if (cancelamentosOpen) {
      setValCancelamentos(projecaoCanc > 0 ? String(projecaoCanc) : "");
    }
  }, [cancelamentosOpen, projecaoCanc]);

  const parseNum = (s: string) => {
    const n = parseFloat(s.replace(",", "."));
    return Number.isFinite(n) && n >= 0 ? n : NaN;
  };

  const handleSave = async () => {
    const v1 = parseNum(val1 || "0");
    const v9 = parseNum(val9 || "0");
    const v10 = parseNum(val10 || "0");
    if ([v1, v9, v10].some((v) => Number.isNaN(v))) {
      toast.error("Informe valores válidos");
      return;
    }
    try {
      await upsertProjecao.mutateAsync({
        year,
        month,
        projecao_faturamento: v1 + v9 + v10,
        projecao_filial_1: v1,
        projecao_filial_9: v9,
        projecao_filial_10: v10,
        projecao_gastos: projecaoGastos,
        projecao_cancelamentos: projecaoCanc,
      });
      toast.success("Projeção atualizada");
      setModalOpen(false);
    } catch (e: any) {
      toast.error(e?.message ?? "Erro ao salvar");
    }
  };

  const handleSaveGastos = async () => {
    const parsed = tetoGastosSchema.safeParse(parseNum(valGastos || "0"));
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Informe valores válidos");
      return;
    }
    try {
      await upsertProjecao.mutateAsync({
        year,
        month,
        projecao_faturamento: projecao,
        projecao_filial_1: projF1,
        projecao_filial_9: projF9,
        projecao_filial_10: projF10,
        projecao_gastos: parsed.data,
        projecao_cancelamentos: projecaoCanc,
      });
      toast.success("Teto de gastos atualizado");
      setGastosOpen(false);
    } catch (e: any) {
      toast.error(e?.message ?? "Erro ao salvar teto de gastos");
    }
  };

  const handleSaveCancelamentos = async () => {
    const parsed = tetoCancelamentosSchema.safeParse(parseNum(valCancelamentos || "0"));
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Informe valores válidos");
      return;
    }
    try {
      await upsertProjecao.mutateAsync({
        year,
        month,
        projecao_faturamento: projecao,
        projecao_filial_1: projF1,
        projecao_filial_9: projF9,
        projecao_filial_10: projF10,
        projecao_gastos: projecaoGastos,
        projecao_cancelamentos: parsed.data,
      });
      toast.success("Teto de cancelamentos atualizado");
      setCancelamentosOpen(false);
    } catch (e: any) {
      toast.error(e?.message ?? "Erro ao salvar teto de cancelamentos");
    }
  };

  const somaPreview = [val1, val9, val10]
    .map((s) => parseNum(s || "0"))
    .reduce((a, b) => a + (Number.isNaN(b) ? 0 : b), 0);

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className={glassCardClass + ` group text-left animate-fade-in transition-colors ${filiaisOpen ? "lg:col-span-3" : ""}`}>
          <button type="button" onClick={() => setFiliaisOpen((v) => !v)} className="w-full text-left cursor-pointer" aria-expanded={filiaisOpen}>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className={cardLabelClass}>Projeção de faturamento</span>
              {canEdit && (
                <button
                  onClick={(e) => { e.stopPropagation(); setModalOpen(true); }}
                  className="text-slate-400 hover:text-cyan-400 transition-colors"
                  title="Editar projeção"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform duration-300 ${filiaisOpen ? "rotate-180" : ""}`} />
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/10">
                <DollarSign className="h-4 w-4 text-emerald-400" />
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-xl md:text-2xl font-bold leading-tight text-emerald-400 drop-shadow-[0_0_12px_rgba(52,211,153,0.35)] whitespace-nowrap">
              {projecao > 0 ? fmt(projecao) : "—"}
            </p>
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-[11px] uppercase tracking-wide text-slate-400">Faturamento atual</span>
              <span className="text-lg font-semibold text-cyan-400 drop-shadow-[0_0_12px_rgba(34,211,238,0.35)]">
                {loadingRecebimentos ? "…" : fmt(faturamento)}
              </span>
              {projecao > 0 && (
                <span className="text-xs text-slate-400">({pct.toFixed(1)}%)</span>
              )}
            </div>
          </div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div className="h-full rounded-full bg-cyan-400 transition-all duration-500" style={{ width: `${pct}%` }} />
          </div>

          {/* Totais do período */}
          <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-white/5 bg-white/[0.02] p-2">
            <div className="flex flex-col items-center text-center">
              <div className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-slate-400">
                <Users className="h-3 w-3" /> Clientes
              </div>
              <span className="text-sm font-semibold text-slate-100">
                {loadingRecebimentos ? "…" : clientes.toLocaleString("pt-BR")}
              </span>
            </div>
            <div className="flex flex-col items-center text-center border-l border-white/5">
              <div className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-slate-400">
                <Receipt className="h-3 w-3" /> Títulos
              </div>
              <span className="text-sm font-semibold text-slate-100">
                {loadingRecebimentos ? "…" : titulosRecebidos.toLocaleString("pt-BR")}
              </span>
            </div>
          </div>

          <p className={cardDescClass}>Recebimentos do mês (IXC) vs. projeção.</p>
          <ModalHint label={filiaisOpen ? "Clique para recolher" : "Clique para ver por filial"} expanded={filiaisOpen} />
          </button>
          <RecebimentosFiliaisModal
            open={filiaisOpen}
            onOpenChange={setFiliaisOpen}
            inline
            porFilial={porFilial}
            porTipoRecebimento={porTipoRecebimento}
            porContaBancaria={porContaBancaria}
            projecaoPorFilial={projecaoPorFilial}
            loading={loadingRecebimentos}
          />
        </div>

        <div className={`${glassCardClass} text-left animate-fade-in ${gastosAlert ? "k2-alert-red" : ""}`}>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className={cardLabelClass}>Projeção de gastos</span>
              {canEdit && (
                <button onClick={() => setGastosOpen(true)} className="text-slate-400 hover:text-rose-400 transition-colors" title="Editar teto de gastos">
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-500/10">
              <DollarSign className="h-4 w-4 text-rose-400" />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-xl md:text-2xl font-bold leading-tight text-rose-400 drop-shadow-[0_0_12px_rgba(251,113,133,0.35)] whitespace-nowrap">
              {fmt(projecaoGastos)}
            </p>
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-[11px] uppercase tracking-wide text-slate-400">Gastos atualizados</span>
              <span className={`text-lg font-semibold ${gastosTextColor} ${gastosGlow}`}>
                {loadingGastos ? "…" : fmt(gastosAtuais)}
              </span>
              <span className="text-xs text-slate-400">({pctGastos.toFixed(1)}%)</span>
            </div>
          </div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div className={`h-full rounded-full transition-all duration-500 ${gastosBarColor}`} style={{ width: `${pctGastos}%` }} />
          </div>
          <p className={cardDescClass}>Consumo em relação ao teto de gastos do mês.</p>
        </div>

        <div className={`${glassCardClass} group text-left animate-fade-in transition-colors ${cancelamentosDetalhesOpen ? "lg:col-span-3" : ""} ${cancAlert ? "k2-alert-red" : ""}`}>
          <button type="button" onClick={() => setCancelamentosDetalhesOpen((v) => !v)} className="w-full text-left cursor-pointer" aria-expanded={cancelamentosDetalhesOpen}>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className={cardLabelClass}>Projeção de cancelamentos</span>
              {canEdit && (
                <button onClick={(e) => { e.stopPropagation(); setCancelamentosOpen(true); }} className="text-slate-400 hover:text-orange-400 transition-colors" title="Editar teto de cancelamentos">
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <ChevronDown className={`h-4 w-4 text-slate-400 transition-transform duration-300 ${cancelamentosDetalhesOpen ? "rotate-180" : ""}`} />
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-orange-500/10">
                <UserMinus className="h-4 w-4 text-orange-400" />
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-3xl md:text-4xl font-bold leading-tight text-orange-400 drop-shadow-[0_0_12px_rgba(251,146,60,0.35)]">
              {projecaoCanc}
            </p>
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-[11px] uppercase tracking-wide text-slate-400">Cancelamentos atuais</span>
              <span className={`text-lg font-semibold ${cancText} ${cancGlow}`}>
                {loadingCancelamentos ? "…" : cancelamentosCount}
              </span>
              <span className="text-xs text-slate-400">({pctCanc.toFixed(1)}%)</span>
            </div>
          </div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
            <div className={`h-full rounded-full transition-all duration-500 ${cancBar}`} style={{ width: `${pctCanc}%` }} />
          </div>
          <p className={cardDescClass}>Cancelamentos elegíveis no mês vs. teto.</p>
          <ModalHint label={cancelamentosDetalhesOpen ? "Clique para recolher" : "Clique para ver condomínios"} expanded={cancelamentosDetalhesOpen} />
          </button>
          <CancelamentosCondominiosModal
            open={cancelamentosDetalhesOpen}
            onOpenChange={setCancelamentosDetalhesOpen}
            inline
            count={cancelamentosCount}
            totalValor={cancelamentosData.totalValor}
            ticketMedio={cancelamentosData.ticketMedio}
            porCondominio={cancelamentosData.porCondominio}
            comparativoEntradasPorCondominio={comparativoEntradas}
            loading={loadingCancelamentos}
            loadingComparativo={comercialDashboard.loading}
          />
        </div>
      </div>

      <RecebimentosFiliaisModal
        open={filiaisOpen}
        onOpenChange={setFiliaisOpen}
        porFilial={porFilial}
        porTipoRecebimento={porTipoRecebimento}
        porContaBancaria={porContaBancaria}
        projecaoPorFilial={projecaoPorFilial}
        loading={loadingRecebimentos}
      />

      <CancelamentosCondominiosModal
        open={cancelamentosDetalhesOpen}
        onOpenChange={setCancelamentosDetalhesOpen}
        count={cancelamentosCount}
        totalValor={cancelamentosData.totalValor}
        ticketMedio={cancelamentosData.ticketMedio}
        porCondominio={cancelamentosData.porCondominio}
        comparativoEntradasPorCondominio={comparativoEntradas}
        loading={loadingCancelamentos}
        loadingComparativo={comercialDashboard.loading}
      />

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Editar projeção de faturamento — {String(month).padStart(2, "0")}/{year}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="proj-itminds">ITMinds (Filial 1)</Label>
              <Input
                id="proj-itminds"
                type="number"
                step="0.01"
                min="0"
                value={val1}
                onChange={(e) => setVal1(e.target.value)}
                placeholder="0,00"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="proj-five">FIVE (Filial 9)</Label>
              <Input
                id="proj-five"
                type="number"
                step="0.01"
                min="0"
                value={val9}
                onChange={(e) => setVal9(e.target.value)}
                placeholder="0,00"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="proj-argo">Argo (Filial 10)</Label>
              <Input
                id="proj-argo"
                type="number"
                step="0.01"
                min="0"
                value={val10}
                onChange={(e) => setVal10(e.target.value)}
                placeholder="0,00"
              />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.02] p-3">
              <span className="text-sm text-slate-400">Projeção total</span>
              <span className="text-base font-semibold text-emerald-400">{fmt(somaPreview)}</span>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleSave} disabled={upsertProjecao.isPending}>
              {upsertProjecao.isPending ? "Salvando…" : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={gastosOpen} onOpenChange={setGastosOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar teto de gastos — {String(month).padStart(2, "0")}/{year}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="teto-gastos">Teto de gastos</Label>
              <Input id="teto-gastos" type="number" step="0.01" min="1" value={valGastos} onChange={(e) => setValGastos(e.target.value)} placeholder="0,00" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setGastosOpen(false)}>Cancelar</Button>
            <Button onClick={handleSaveGastos} disabled={upsertProjecao.isPending}>
              {upsertProjecao.isPending ? "Salvando…" : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={cancelamentosOpen} onOpenChange={setCancelamentosOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar teto de cancelamentos — {String(month).padStart(2, "0")}/{year}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="teto-cancelamentos">Teto de cancelamentos</Label>
              <Input id="teto-cancelamentos" type="number" step="1" min="1" value={valCancelamentos} onChange={(e) => setValCancelamentos(e.target.value)} placeholder="0" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCancelamentosOpen(false)}>Cancelar</Button>
            <Button onClick={handleSaveCancelamentos} disabled={upsertProjecao.isPending}>
              {upsertProjecao.isPending ? "Salvando…" : "Salvar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

export default KpisFinanceiroCards;
