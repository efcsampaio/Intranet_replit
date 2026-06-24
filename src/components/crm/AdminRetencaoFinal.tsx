import { useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  Pagination, PaginationContent, PaginationItem, PaginationLink,
  PaginationNext, PaginationPrevious,
} from "@/components/ui/pagination";
import {
  Upload, Download, Play, LifeBuoy, Search, RefreshCcw, Trash2, Sparkles, MessagesSquare, Archive, History,
} from "lucide-react";
import { Link } from "react-router-dom";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useRetencaoFinal, dispatchRetencaoNow, RetencaoMotivo, RetencaoStatus, RetencaoFinalRow } from "@/hooks/useRetencaoFinal";
import RetencaoFinalImportDialog from "./RetencaoFinalImportDialog";
import { RetencaoFinalCampaignsModal } from "./RetencaoFinalCampaignsModal";
import ConversaModal from "@/components/agenda/ConversaModal";

const PAGE_SIZE = 10;

const MOTIVO_LABEL: Record<RetencaoMotivo, string> = {
  inadimplencia: "Inadimplência",
  mudanca_endereco: "Mudança de endereço",
  insatisfacao: "Insatisfação",
  outros: "Outros",
};

const MOTIVO_COLOR: Record<RetencaoMotivo, string> = {
  inadimplencia: "bg-red-500/15 text-red-300 border-red-500/30",
  mudanca_endereco: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  insatisfacao: "bg-purple-500/15 text-purple-300 border-purple-500/30",
  outros: "bg-slate-500/15 text-slate-300 border-slate-500/30",
};

const STATUS_LABEL: Record<RetencaoStatus, string> = {
  pending_enrichment: "Sem dados",
  ready: "Aguardando",
  sent: "Enviado",
  responded: "Respondeu",
  encaminhado: "Encaminhado K2Cob",
  recuperado: "Recuperado",
  perdido: "Perdido",
  cancelled: "Cancelado",
  failed: "Falha",
  blacklist: "Blacklist",
};

const STATUS_COLOR: Record<RetencaoStatus, string> = {
  pending_enrichment: "bg-slate-500/15 text-slate-300 border-slate-500/30",
  ready: "bg-blue-500/15 text-blue-300 border-blue-500/30",
  sent: "bg-cyan-500/15 text-cyan-300 border-cyan-500/30",
  responded: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  encaminhado: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  recuperado: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  perdido: "bg-red-500/15 text-red-300 border-red-500/30",
  cancelled: "bg-slate-500/15 text-slate-300 border-slate-500/30",
  failed: "bg-red-500/15 text-red-300 border-red-500/30",
  blacklist: "bg-zinc-500/15 text-zinc-300 border-zinc-500/30",
};

function formatPhone(p?: string | null) {
  if (!p) return "—";
  const d = p.replace(/\D/g, "");
  if (d.length < 10) return p;
  const country = d.length > 11 ? d.slice(0, d.length - 11) : "";
  const rest = d.slice(-11);
  const ddd = rest.slice(0, 2);
  const a = rest.slice(2, 7);
  const b = rest.slice(7);
  return `${country ? `+${country} ` : ""}(${ddd}) ${a}-${b}`;
}

export function AdminRetencaoFinal() {
  const [importOpen, setImportOpen] = useState(false);
  const [motivo, setMotivo] = useState<RetencaoMotivo | "all">("all");
  const [status, setStatus] = useState<RetencaoStatus | "all">("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [dispatching, setDispatching] = useState(false);
  const [dispatchDialogOpen, setDispatchDialogOpen] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<string>("retencaofinalespecial1");
  const [enriching, setEnriching] = useState(false);
  const [deleteScope, setDeleteScope] = useState<null | "filtered" | "all">(null);
  const [deleting, setDeleting] = useState(false);
  const [convClient, setConvClient] = useState<RetencaoFinalRow | null>(null);
  const [campaignFilter, setCampaignFilter] = useState<string | "active">("active");
  const [campaignsModal, setCampaignsModal] = useState<null | "close" | "history">(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [dispatchScope, setDispatchScope] = useState<"selected" | "queue">("queue");

  async function handleEnrich() {
    setEnriching(true);
    try {
      const { data, error } = await supabase.functions.invoke("retencao-final-enrich", { body: { limit: 1000 } });
      if (error) throw error;
      toast.success(`Enriquecidos ${data?.ready ?? 0} • ${data?.still_pending ?? 0} sem telefone no IXC`);
      reload();
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao enriquecer");
    } finally {
      setEnriching(false);
    }
  }

  const { rows, stats, loading, reload, activeCampaign } = useRetencaoFinal({ motivo, status, search, campaignId: campaignFilter });

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const pageRows = useMemo(
    () => rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [rows, page],
  );

  // IDs selecionáveis = somente os que estão "ready" (prontos para envio)
  const readyIds = useMemo(
    () => rows.filter((r) => r.status === "ready").map((r) => r.id),
    [rows],
  );
  const selectedReadyIds = useMemo(
    () => readyIds.filter((id) => selectedIds.has(id)),
    [readyIds, selectedIds],
  );

  function toggleOne(id: string, checked: boolean) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id); else next.delete(id);
      return next;
    });
  }
  function toggleAllVisible(checked: boolean) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const r of pageRows) {
        if (r.status !== "ready") continue;
        if (checked) next.add(r.id); else next.delete(r.id);
      }
      return next;
    });
  }
  function clearSelection() { setSelectedIds(new Set()); }

  function openDispatchDialog() {
    setDispatchScope(selectedReadyIds.length > 0 ? "selected" : "queue");
    setDispatchDialogOpen(true);
  }

  async function handleDispatch() {
    setDispatching(true);
    try {
      const ids = dispatchScope === "selected" ? selectedReadyIds : undefined;
      const res: any = await dispatchRetencaoNow(ids?.length ?? 20, selectedTemplate, ids);
      toast.success(`Disparados ${res?.processed ?? 0} clientes • ${res?.pending ?? 0} na fila`);
      setDispatchDialogOpen(false);
      if (dispatchScope === "selected") clearSelection();
      reload();
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao disparar");
    } finally {
      setDispatching(false);
    }
  }

  async function handleDelete() {
    if (!deleteScope) return;
    setDeleting(true);
    try {
      let q = supabase.from("retencao_final_alvo").delete();
      if (deleteScope === "filtered") {
        if (motivo !== "all") q = q.eq("motivo_categoria", motivo);
        if (status !== "all") q = q.eq("status", status);
        if (search.trim()) q = q.ilike("client_name", `%${search.trim()}%`);
        if (motivo === "all" && status === "all" && !search.trim()) {
          // sem filtros = mesmo efeito que "all": exigir confirmação explícita
          q = q.not("id", "is", null);
        }
      } else {
        q = q.not("id", "is", null);
      }
      const { data, error } = await q.select("id");
      if (error) throw error;
      toast.success(`Excluídos ${data?.length ?? 0} registros`);
      setDeleteScope(null);
      reload();
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao excluir");
    } finally {
      setDeleting(false);
    }
  }

  function exportXlsx() {
    const data = rows.map((r) => ({
      Nome: r.client_name,
      Telefone: r.phone,
      Cidade: r.city,
      Motivo: MOTIVO_LABEL[r.motivo_categoria] ?? r.motivo_categoria,
      "Motivo (texto)": r.motivo_raw,
      Status: STATUS_LABEL[r.status] ?? r.status,
      "Último envio": r.sent_at,
      "Última msg": r.last_message_at,
      Resultado: r.outcome,
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Retencao Final");
    const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" });
    const blob = new Blob([buf], { type: "application/octet-stream" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `retencao-final-${new Date().toISOString().slice(0, 10)}.xlsx`;
    a.click();
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold flex items-center gap-2">
            <LifeBuoy className="h-5 w-5 text-k2-cyan" />
            Retenção Final
          </h2>
          <p className="text-sm text-slate-400 mt-1 max-w-2xl">
            Clientes que já solicitaram cancelamento e aguardam encerramento. Última chance —
            Cecilia aborda automaticamente com ofertas escalonadas conforme o motivo.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline"
            className="border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200">
            <Link to="/k2cob?view=agente">
              <MessagesSquare className="h-4 w-4 mr-2" />
              Atender ao vivo
            </Link>
          </Button>
          <Button variant="ghost" onClick={reload} disabled={loading} className="text-emerald-300 hover:text-emerald-200 hover:bg-emerald-500/10">
            <RefreshCcw className={`h-4 w-4 mr-2 ${loading ? "animate-spin" : ""}`} />
            Atualizar
          </Button>
          <Button variant="ghost" onClick={exportXlsx} disabled={!rows.length}>
            <Download className="h-4 w-4 mr-2" /> Exportar
          </Button>
          <Button onClick={handleEnrich} disabled={enriching || !stats.pending}
            className="bg-violet-500/20 border border-violet-500/40 text-violet-300 hover:bg-violet-500/30">
            <Sparkles className={`h-4 w-4 mr-2 ${enriching ? "animate-pulse" : ""}`} />
            Enriquecer pendentes ({stats.pending})
          </Button>
          <Button onClick={openDispatchDialog} disabled={dispatching || (!stats.ready && selectedReadyIds.length === 0)}
            className="bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30">
            <Play className="h-4 w-4 mr-2" />
            {selectedReadyIds.length > 0
              ? `Disparar selecionados (${selectedReadyIds.length})`
              : `Disparar fila (${stats.ready})`}
          </Button>
          <Button variant="ghost" onClick={() => setCampaignsModal("history")}
            className="text-slate-300 hover:text-slate-100 hover:bg-white/5">
            <History className="h-4 w-4 mr-2" /> Histórico
          </Button>
          <Button onClick={() => setCampaignsModal("close")}
            className="bg-amber-500/20 border border-amber-500/40 text-amber-200 hover:bg-amber-500/30">
            <Archive className="h-4 w-4 mr-2" /> Encerrar campanha
          </Button>
          <Button onClick={() => setImportOpen(true)}
            className="bg-k2-cyan/20 border border-k2-cyan/40 text-k2-cyan hover:bg-k2-cyan/30">
            <Upload className="h-4 w-4 mr-2" /> Importar XLSX
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="text-red-300 hover:text-red-200 hover:bg-red-500/10">
                <Trash2 className="h-4 w-4 mr-2" /> Excluir base
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                disabled={!rows.length}
                onClick={() => setDeleteScope("filtered")}
              >
                Excluir filtrados ({rows.length})
              </DropdownMenuItem>
              <DropdownMenuItem
                className="text-red-400 focus:text-red-300"
                onClick={() => setDeleteScope("all")}
              >
                Excluir toda a base
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-400">Campanha:</span>
        {campaignFilter === "active" ? (
          <Badge className="bg-emerald-500/20 text-emerald-300 border-emerald-500/40">
            {activeCampaign?.nome ?? "Ativa"} (ativa)
          </Badge>
        ) : (
          <>
            <Badge variant="outline" className="border-amber-500/30 text-amber-300">
              Visualizando campanha encerrada (somente leitura)
            </Badge>
            <Button size="sm" variant="ghost" onClick={() => { setCampaignFilter("active"); setPage(1); }}
              className="text-emerald-300 hover:bg-emerald-500/10">
              Voltar para a ativa
            </Button>
          </>
        )}
      </div>

      <AlertDialog open={!!deleteScope} onOpenChange={(o) => !o && setDeleteScope(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteScope === "all" ? "Excluir toda a base?" : "Excluir registros filtrados?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteScope === "all"
                ? "Isso vai apagar TODOS os clientes da Retenção Final. Ação irreversível."
                : `Serão excluídos ${rows.length} registros que correspondem aos filtros atuais. Ação irreversível.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              onClick={(e) => { e.preventDefault(); handleDelete(); }}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              {deleting ? "Excluindo…" : "Confirmar exclusão"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-3">
        <KpiCard label="Total" value={stats.total} active={status === "all"} onClick={() => { setStatus("all"); setPage(1); }} />
        <KpiCard label="Sem dados" value={stats.pending} tone="slate" active={status === "pending_enrichment"} onClick={() => { setStatus("pending_enrichment"); setPage(1); }} />
        <KpiCard label="Aguardando" value={stats.ready} tone="blue" active={status === "ready"} onClick={() => { setStatus("ready"); setPage(1); }} />
        <KpiCard label="Enviados" value={stats.sent} tone="cyan" active={status === "sent"} onClick={() => { setStatus("sent"); setPage(1); }} />
        <KpiCard label="Responderam" value={stats.responded} tone="amber" active={status === "responded"} onClick={() => { setStatus("responded"); setPage(1); }} />
        <KpiCard label="Encaminhados" value={stats.encaminhado} tone="indigo" active={status === "encaminhado"} onClick={() => { setStatus("encaminhado"); setPage(1); }} />
        <KpiCard label="Recuperados" value={stats.recuperado} tone="emerald" active={status === "recuperado"} onClick={() => { setStatus("recuperado"); setPage(1); }} />
        <KpiCard label="Perdidos" value={stats.perdido} tone="red" active={status === "perdido"} onClick={() => { setStatus("perdido"); setPage(1); }} />
      </div>

      <Card className="bg-slate-900/60 border-white/10 p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <Input
              placeholder="Buscar por nome…"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              className="pl-9 bg-slate-950/40 border-white/10"
            />
          </div>
          <Select value={motivo} onValueChange={(v) => { setMotivo(v as any); setPage(1); }}>
            <SelectTrigger className="bg-slate-950/40 border-white/10"><SelectValue placeholder="Motivo" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os motivos</SelectItem>
              <SelectItem value="inadimplencia">Inadimplência</SelectItem>
              <SelectItem value="mudanca_endereco">Mudança de endereço</SelectItem>
              <SelectItem value="insatisfacao">Insatisfação</SelectItem>
              <SelectItem value="outros">Outros</SelectItem>
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={(v) => { setStatus(v as any); setPage(1); }}>
            <SelectTrigger className="bg-slate-950/40 border-white/10"><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os status</SelectItem>
              <SelectItem value="pending_enrichment">Sem dados</SelectItem>
              <SelectItem value="ready">Aguardando</SelectItem>
              <SelectItem value="sent">Enviado</SelectItem>
              <SelectItem value="responded">Respondeu</SelectItem>
              <SelectItem value="encaminhado">Encaminhado K2Cob</SelectItem>
              <SelectItem value="recuperado">Recuperado</SelectItem>
              <SelectItem value="perdido">Perdido</SelectItem>
              <SelectItem value="failed">Falha</SelectItem>
              <SelectItem value="blacklist">Blacklist</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {selectedReadyIds.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-sm text-emerald-200">
            <span>
              {selectedReadyIds.length} cliente(s) selecionado(s) para disparo
            </span>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={clearSelection} className="text-emerald-200 hover:bg-emerald-500/10">
                Limpar seleção
              </Button>
              <Button size="sm" onClick={openDispatchDialog}
                className="bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/30">
                <Play className="h-4 w-4 mr-2" /> Disparar selecionados
              </Button>
            </div>
          </div>
        )}

        <div className="rounded-lg border border-white/10 overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="border-white/10 hover:bg-transparent">
                <TableHead className="w-10 text-slate-400">
                  {(() => {
                    const visibleReady = pageRows.filter((r) => r.status === "ready");
                    const allChecked = visibleReady.length > 0 && visibleReady.every((r) => selectedIds.has(r.id));
                    const someChecked = visibleReady.some((r) => selectedIds.has(r.id));
                    return (
                      <Checkbox
                        checked={allChecked ? true : someChecked ? "indeterminate" : false}
                        disabled={visibleReady.length === 0}
                        onCheckedChange={(c) => toggleAllVisible(Boolean(c))}
                        aria-label="Selecionar todos prontos desta página"
                      />
                    );
                  })()}
                </TableHead>
                <TableHead className="text-slate-400">Cliente</TableHead>
                <TableHead className="text-slate-400">Telefone</TableHead>
                <TableHead className="text-slate-400">Cidade</TableHead>
                <TableHead className="text-slate-400">Motivo</TableHead>
                <TableHead className="text-slate-400">Status</TableHead>
                <TableHead className="text-slate-400">Último envio</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                <TableRow><TableCell colSpan={7} className="text-center text-slate-500 py-8">Carregando…</TableCell></TableRow>
              ) : pageRows.length === 0 ? (
                <TableRow><TableCell colSpan={7} className="text-center text-slate-500 py-8">
                  Nenhum cliente. Importe um XLSX para começar.
                </TableCell></TableRow>
              ) : pageRows.map((r) => {
                const isReady = r.status === "ready";
                const checked = selectedIds.has(r.id);
                return (
                  <TableRow
                    key={r.id}
                    className="border-white/5 hover:bg-white/5 cursor-pointer"
                    onClick={() => setConvClient(r)}
                    title="Ver conversa"
                  >
                    <TableCell onClick={(e) => e.stopPropagation()} className="w-10">
                      <Checkbox
                        checked={checked}
                        disabled={!isReady}
                        onCheckedChange={(c) => toggleOne(r.id, Boolean(c))}
                        aria-label={`Selecionar ${r.client_name}`}
                        title={isReady ? "Selecionar para disparo" : "Apenas clientes 'Aguardando' podem ser disparados"}
                      />
                    </TableCell>
                    <TableCell className="font-medium text-slate-200 underline-offset-2 hover:underline">{r.client_name}</TableCell>
                    <TableCell className="text-slate-400">{formatPhone(r.phone)}</TableCell>
                    <TableCell className="text-slate-400">{r.city ?? "—"}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={MOTIVO_COLOR[r.motivo_categoria] ?? ""}>
                        {MOTIVO_LABEL[r.motivo_categoria] ?? r.motivo_categoria}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={STATUS_COLOR[r.status] ?? ""}>
                        {STATUS_LABEL[r.status] ?? r.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-slate-400 text-sm">
                      {r.sent_at ? new Date(r.sent_at).toLocaleString("pt-BR") : "—"}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>


        {totalPages > 1 && (
          <Pagination>
            <PaginationContent>
              <PaginationItem>
                <PaginationPrevious
                  className="text-white"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                />
              </PaginationItem>
              {Array.from({ length: totalPages }).slice(0, 7).map((_, i) => {
                const p = i + 1;
                return (
                  <PaginationItem key={p}>
                    <PaginationLink
                      isActive={p === page}
                      className="text-white"
                      onClick={() => setPage(p)}>{p}</PaginationLink>
                  </PaginationItem>
                );
              })}
              <PaginationItem>
                <PaginationNext
                  className="text-white"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                />
              </PaginationItem>
            </PaginationContent>
          </Pagination>
        )}
      </Card>

      <RetencaoFinalImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={() => reload()}
      />

      <ConversaModal
        open={!!convClient}
        onOpenChange={(o) => !o && setConvClient(null)}
        phone={convClient?.phone ?? null}
        clientName={convClient?.client_name}
        retencaoId={convClient?.id ?? null}
        onHandoff={() => reload()}
      />

      <RetencaoFinalCampaignsModal
        open={!!campaignsModal}
        onOpenChange={(o) => !o && setCampaignsModal(null)}
        mode={campaignsModal ?? "history"}
        activeCampaign={activeCampaign}
        onSelectCampaign={(id) => { setCampaignFilter(id); setPage(1); }}
        onClosed={() => { setCampaignFilter("active"); reload(); }}
      />

      <Dialog open={dispatchDialogOpen} onOpenChange={(o) => !dispatching && setDispatchDialogOpen(o)}>
        <DialogContent className="bg-slate-900 border-white/10">
          <DialogHeader>
            <DialogTitle className="text-slate-100">Disparar Retenção Final</DialogTitle>
            <DialogDescription>
              Escolha o público e o template aprovado na Meta para abrir as conversas.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <div className="text-xs uppercase tracking-wide text-slate-400">Público</div>
              <RadioGroup
                value={dispatchScope}
                onValueChange={(v) => setDispatchScope(v as "selected" | "queue")}
                className="space-y-2"
              >
                <Label
                  htmlFor="scope-selected"
                  className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition ${
                    selectedReadyIds.length === 0
                      ? "border-white/5 bg-slate-950/20 opacity-50 cursor-not-allowed"
                      : "border-white/10 bg-slate-950/40 hover:bg-slate-800/40"
                  }`}
                >
                  <RadioGroupItem value="selected" id="scope-selected" className="mt-0.5" disabled={selectedReadyIds.length === 0} />
                  <div className="flex-1">
                    <div className="text-sm font-medium text-slate-100">
                      Apenas selecionados ({selectedReadyIds.length})
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      Dispara só os clientes marcados na tabela.
                    </div>
                  </div>
                </Label>
                <Label
                  htmlFor="scope-queue"
                  className="flex items-start gap-3 rounded-lg border border-white/10 bg-slate-950/40 p-3 cursor-pointer hover:bg-slate-800/40 transition"
                >
                  <RadioGroupItem value="queue" id="scope-queue" className="mt-0.5" />
                  <div className="flex-1">
                    <div className="text-sm font-medium text-slate-100">
                      Toda a fila ({stats.ready})
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      Dispara em lote os próximos 20 clientes prontos por horário.
                    </div>
                  </div>
                </Label>
              </RadioGroup>
            </div>

            <div className="space-y-2">
              <div className="text-xs uppercase tracking-wide text-slate-400">Template</div>
              <RadioGroup value={selectedTemplate} onValueChange={setSelectedTemplate} className="space-y-2">
                {[
                  { id: "retencaofinalespecial1", label: "retencaofinalespecial1", hint: "Variação 1 — abordagem principal" },
                  { id: "retencaofinalespecial3", label: "retencaofinalespecial3", hint: "Variação 3 — alternativa" },
                  { id: "retencaofinalespecial22", label: "retencaofinalespecial22", hint: "Variação 22 — alternativa" },
                ].map((t) => (
                  <Label
                    key={t.id}
                    htmlFor={`tpl-${t.id}`}
                    className="flex items-start gap-3 rounded-lg border border-white/10 bg-slate-950/40 p-3 cursor-pointer hover:bg-slate-800/40 transition"
                  >
                    <RadioGroupItem value={t.id} id={`tpl-${t.id}`} className="mt-0.5" />
                    <div className="flex-1">
                      <div className="text-sm font-medium text-slate-100">{t.label}</div>
                      <div className="text-xs text-slate-400 mt-0.5">{t.hint}</div>
                    </div>
                  </Label>
                ))}
              </RadioGroup>
            </div>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setDispatchDialogOpen(false)} disabled={dispatching}>
              Cancelar
            </Button>
            <Button
              onClick={handleDispatch}
              disabled={
                dispatching ||
                !selectedTemplate ||
                (dispatchScope === "selected" && selectedReadyIds.length === 0) ||
                (dispatchScope === "queue" && !stats.ready)
              }
              className="bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30"
            >
              <Play className="h-4 w-4 mr-2" />
              {dispatching
                ? "Disparando…"
                : dispatchScope === "selected"
                ? `Disparar ${selectedReadyIds.length} selecionado(s)`
                : `Disparar fila (${stats.ready})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function KpiCard({ label, value, tone, active, onClick }: { label: string; value: number; tone?: "slate" | "blue" | "cyan" | "amber" | "emerald" | "red" | "indigo"; active?: boolean; onClick?: () => void }) {
  const colors: Record<string, string> = {
    slate: "border-slate-500/30 bg-slate-500/5",
    blue: "border-blue-500/30 bg-blue-500/5",
    cyan: "border-cyan-500/30 bg-cyan-500/5",
    amber: "border-amber-500/30 bg-amber-500/5",
    emerald: "border-emerald-500/30 bg-emerald-500/5",
    red: "border-red-500/30 bg-red-500/5",
    indigo: "border-indigo-500/30 bg-indigo-500/5",
    default: "border-white/10 bg-slate-900/40",
  };
  const cls = colors[tone ?? "default"];
  return (
    <Card
      onClick={onClick}
      className={`p-3 ${cls} ${onClick ? "cursor-pointer hover:brightness-125 transition" : ""} ${active ? "ring-2 ring-k2-cyan/60" : ""}`}
      title={onClick ? "Filtrar por este status" : undefined}
    >
      <div className="text-xs text-slate-400 uppercase tracking-wide">{label}</div>
      <div className="text-2xl font-semibold text-slate-100 mt-1">{value}</div>
    </Card>
  );
}

export default AdminRetencaoFinal;
