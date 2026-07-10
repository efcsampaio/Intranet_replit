import { useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Loader2, RefreshCw, Download, CheckCircle2, RotateCcw, Search,
  AlertTriangle, Database, PhoneOff, ChevronLeft, ChevronRight,
} from "lucide-react";
import {
  useIxcEnriquecerList,
  useAbortedToday,
  useAutoAbortedToday,
  useMarkEnriquecido,
  useReopenEnriquecer,
  useRunIngestNow,
  type IxcEnriquecerRow,
} from "@/hooks/useIxcEnriquecer";
import { toast } from "@/hooks/use-toast";
import { useIsMobile } from "@/hooks/use-mobile";

const PAGE_SIZE = 20;

const fmtPhone = (p: string) => {
  const d = (p || "").replace(/\D/g, "");
  if (d.length === 13) return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  if (d.length === 12) return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`;
  return p;
};

const fmtDate = (iso: string | null) => {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("pt-BR", {
      day: "2-digit", month: "2-digit", year: "2-digit",
      hour: "2-digit", minute: "2-digit",
    });
  } catch { return iso; }
};

const SOURCE_MAP: Record<string, string> = {
  renov_ia: "Renov_IA",
  lembrete_d1: "Lembrete D-1",
  k2cob: "K2Cob",
  sorte_ultima_chamada: "Sorte Última",
  retencao_final: "Retenção Final",
  winback: "Winback",
  atlas_piloto: "Atlas",
  whatsapp: "WhatsApp",
};
const sourceLabel = (s: string | null) => SOURCE_MAP[s ?? ""] ?? (s ?? "—");

function StatusBadge({ raw }: { raw: string | null }) {
  const v = (raw ?? "").trim();
  if (!v) return <span className="text-xs text-muted-foreground">—</span>;
  const s = v.toUpperCase();
  const isAtivo = s === "S" || s === "A" || /ATIV/.test(s);
  const isInativo = s === "N" || s === "I" || /INATIV|CANCEL|DESATIV/.test(s);
  const cls = isAtivo
    ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
    : isInativo
    ? "bg-slate-500/20 text-slate-300 border-slate-500/40"
    : "bg-amber-500/15 text-amber-300 border-amber-500/30";
  const label = isAtivo ? "Ativo" : isInativo ? "Inativo" : v;
  return <Badge variant="outline" className={`text-xs ${cls}`}>{label}</Badge>;
}

export default function IxcEnriquecerPage() {
  const [tab, setTab] = useState<"pending" | "resolved" | "all">("pending");
  const [search, setSearch] = useState("");
  const [campaignFilter, setCampaignFilter] = useState<string>("all");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [note, setNote] = useState("");
  const isMobile = useIsMobile();

  const { data: rows = [], isLoading, refetch, isFetching } = useIxcEnriquecerList(tab);
  const { data: aborted = [] } = useAbortedToday();
  const { data: autoAbortedToday = 0 } = useAutoAbortedToday();
  const abortedTotal = aborted.length + autoAbortedToday;
  const markMut = useMarkEnriquecido();
  const reopenMut = useReopenEnriquecer();
  const ingestMut = useRunIngestNow();

  const campaignOptions = useMemo(() => {
    const set = new Set<string>();
    rows.forEach((r) => r.source_queue && set.add(r.source_queue));
    return Array.from(set).sort();
  }, [rows]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (campaignFilter !== "all" && r.source_queue !== campaignFilter) return false;
      if (!s) return true;
      const campLabel = sourceLabel(r.source_queue).toLowerCase();
      return (
        r.phone?.toLowerCase().includes(s) ||
        r.client_name?.toLowerCase().includes(s) ||
        campLabel.includes(s) ||
        (r.source_queue ?? "").toLowerCase().includes(s)
      );
    });
  }, [rows, search, campaignFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = useMemo(
    () => filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [filtered, currentPage],
  );

  // reset page when filters change
  useMemo(() => { setPage(1); }, [search, campaignFilter, tab]);

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  };

  const toggleAllPage = () => {
    const pageIds = pageRows.map((r) => r.id);
    const allSelected = pageIds.every((id) => selected.has(id));
    setSelected((prev) => {
      const n = new Set(prev);
      if (allSelected) pageIds.forEach((id) => n.delete(id));
      else pageIds.forEach((id) => n.add(id));
      return n;
    });
  };

  const doMark = async () => {
    try {
      await markMut.mutateAsync({ ids: Array.from(selected), note: note.trim() || undefined });
      toast({ title: "Marcados como enriquecidos", description: `${selected.size} cliente(s) removidos do bloqueio.` });
      setSelected(new Set());
      setNote("");
      setConfirmOpen(false);
    } catch (e: any) {
      toast({ title: "Erro", description: e?.message ?? "Falha ao marcar", variant: "destructive" });
    }
  };

  const doReopen = async (id: string) => {
    try {
      await reopenMut.mutateAsync(id);
      toast({ title: "Registro reaberto", description: "Cliente voltou para a base pendente." });
    } catch (e: any) {
      toast({ title: "Erro", description: e?.message ?? "Falha ao reabrir", variant: "destructive" });
    }
  };

  const doIngest = async () => {
    try {
      const r: any = await ingestMut.mutateAsync();
      toast({
        title: "Sincronização concluída",
        description: `Novos: ${r?.inserted ?? 0} · Atualizados: ${r?.updated ?? 0}`,
      });
    } catch (e: any) {
      toast({ title: "Erro na sincronização", description: e?.message ?? "", variant: "destructive" });
    }
  };

  const exportXlsx = () => {
    const data = filtered.map((r) => ({
      Cliente: r.client_name || "",
      Telefone: fmtPhone(r.phone),
      "Telefone (E.164)": (r.phone || "").replace(/\D/g, ""),
      "Status Cliente": r.status_cliente || "",
      Origem: sourceLabel(r.source_queue),
      "Nº Falhas": r.error_count,
      "Última falha em": fmtDate(r.last_error_at),
      "Motivo": r.last_error_reason || "",
      "Enriquecido em": fmtDate(r.enriched_at),
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "IXC Enriquecer");
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    XLSX.writeFile(wb, `ixc-enriquecer-${stamp}.xlsx`);
  };

  const pendingCount = tab === "pending" ? rows.length : rows.filter((r) => !r.enriched_at).length;
  const showCheckbox = tab !== "resolved";
  const pageAllChecked = pageRows.length > 0 && pageRows.every((r) => selected.has(r.id));

  return (
    <div className="space-y-4">
      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card className="p-4 flex items-center gap-3 bg-rose-500/5 border-rose-500/20">
          <PhoneOff className="h-7 w-7 sm:h-8 sm:w-8 text-rose-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs text-muted-foreground">Base pendente</div>
            <div className="text-xl sm:text-2xl font-semibold text-rose-300">{pendingCount}</div>
          </div>
        </Card>
        <Card className="p-4 flex items-center gap-3 bg-amber-500/5 border-amber-500/20">
          <AlertTriangle className="h-7 w-7 sm:h-8 sm:w-8 text-amber-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs text-muted-foreground">Abortados hoje</div>
            <div className="text-xl sm:text-2xl font-semibold text-amber-300">{abortedTotal}</div>
            <div className="text-[10px] text-muted-foreground">
              {aborted.length} guard · {autoAbortedToday} auto (≥5 falhas)
            </div>
          </div>
        </Card>
        <Card className="p-4 flex items-center gap-3 bg-sky-500/5 border-sky-500/20">
          <Database className="h-7 w-7 sm:h-8 sm:w-8 text-sky-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs text-muted-foreground">No filtro atual</div>
            <div className="text-xl sm:text-2xl font-semibold text-sky-300">{filtered.length}</div>
          </div>
        </Card>
      </div>

      <Card className="p-3 sm:p-4 space-y-3">
        {/* Toolbar */}
        <div className="space-y-2">
          <Tabs value={tab} onValueChange={(v) => { setTab(v as any); setSelected(new Set()); }}>
            <TabsList className="w-full sm:w-auto grid grid-cols-3 sm:inline-flex">
              <TabsTrigger value="pending">Pendentes</TabsTrigger>
              <TabsTrigger value="resolved">Enriquecidos</TabsTrigger>
              <TabsTrigger value="all">Todos</TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="h-4 w-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Buscar por nome, telefone ou campanha…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-8 h-9"
              />
            </div>
            <Select value={campaignFilter} onValueChange={setCampaignFilter}>
              <SelectTrigger className="h-9 w-full sm:w-56">
                <SelectValue placeholder="Campanha" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as campanhas</SelectItem>
                {campaignOptions.map((c) => (
                  <SelectItem key={c} value={c}>{sourceLabel(c)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selected.size > 0 && tab !== "resolved" && (
              <Button
                size="sm"
                onClick={() => setConfirmOpen(true)}
                className="bg-emerald-600 hover:bg-emerald-500 gap-1.5 flex-1 sm:flex-none"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span className="truncate">Marcar {selected.size}</span>
              </Button>
            )}
            <Button
              size="sm"
              onClick={exportXlsx}
              disabled={filtered.length === 0}
              className="gap-1.5 bg-sky-600 hover:bg-sky-500 text-white flex-1 sm:flex-none"
            >
              <Download className="h-4 w-4" /> XLSX
            </Button>
            <Button
              size="sm"
              onClick={doIngest}
              disabled={ingestMut.isPending}
              className="gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white flex-1 sm:flex-none"
            >
              {ingestMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Database className="h-4 w-4" />}
              Sincronizar
            </Button>
            <Button variant="ghost" size="sm" onClick={() => refetch()} disabled={isFetching}>
              {isFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            </Button>
          </div>
        </div>

        {isMobile ? (
          // MOBILE: card list
          <div className="space-y-2">
            {showCheckbox && pageRows.length > 0 && (
              <div className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
                <Checkbox checked={pageAllChecked} onCheckedChange={toggleAllPage} />
                <span>Selecionar página</span>
              </div>
            )}
            {isLoading && rows.length === 0 && (
              <div className="text-center text-muted-foreground py-10 text-sm">
                <Loader2 className="h-4 w-4 animate-spin inline mr-2" /> Carregando…
              </div>
            )}
            {!isLoading && pageRows.length === 0 && (
              <div className="text-center text-muted-foreground py-10 text-sm">
                {tab === "pending" ? "Nenhum cliente pendente 🎉" : "Nenhum registro."}
              </div>
            )}
            {pageRows.map((r) => (
              <div key={r.id} className="rounded-lg border p-3 space-y-2 bg-card">
                <div className="flex items-start gap-2">
                  {showCheckbox && (
                    <Checkbox
                      checked={selected.has(r.id)}
                      onCheckedChange={() => toggleOne(r.id)}
                      className="mt-1"
                    />
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-sm truncate text-foreground">
                      {r.client_name || <span className="text-muted-foreground">Sem nome</span>}
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">{fmtPhone(r.phone)}</div>
                  </div>
                  <StatusBadge raw={r.status_cliente} />
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <Badge variant="outline" className="text-[10px]">{sourceLabel(r.source_queue)}</Badge>
                  <Badge className="bg-rose-500/15 text-rose-300 border-rose-500/30 hover:bg-rose-500/15 text-[10px]">
                    {r.error_count} falha{r.error_count === 1 ? "" : "s"}
                  </Badge>
                  <span className="text-muted-foreground text-[11px]">{fmtDate(r.last_error_at)}</span>
                </div>
                {r.last_error_reason && (
                  <div className="text-[11px] text-rose-400 line-clamp-2">{r.last_error_reason}</div>
                )}
                {r.enriched_at && (
                  <div className="flex items-center justify-between pt-1 border-t">
                    <span className="text-[11px] text-emerald-400">Enriquecido {fmtDate(r.enriched_at)}</span>
                    <Button size="sm" variant="ghost" onClick={() => doReopen(r.id)} className="h-7 gap-1 text-xs">
                      <RotateCcw className="h-3 w-3" /> Reabrir
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        ) : (
          <ScrollArea className="h-[60vh] rounded border">
            <Table>
              <TableHeader className="sticky top-0 bg-background z-10">
                <TableRow>
                  {showCheckbox && (
                    <TableHead className="w-10">
                      <Checkbox checked={pageAllChecked} onCheckedChange={toggleAllPage} />
                    </TableHead>
                  )}
                  <TableHead>Cliente</TableHead>
                  <TableHead>Telefone</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Origem</TableHead>
                  <TableHead className="text-center">Falhas</TableHead>
                  <TableHead>Última falha</TableHead>
                  <TableHead>Motivo</TableHead>
                  {tab === "resolved" && <TableHead>Enriquecido em</TableHead>}
                  <TableHead className="w-24"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading && rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={10} className="text-center text-muted-foreground py-10">
                      <Loader2 className="h-4 w-4 animate-spin inline mr-2" /> Carregando…
                    </TableCell>
                  </TableRow>
                )}
                {!isLoading && pageRows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={10} className="text-center text-muted-foreground py-10">
                      {tab === "pending" ? "Nenhum cliente pendente 🎉" : "Nenhum registro."}
                    </TableCell>
                  </TableRow>
                )}
                {pageRows.map((r) => (
                  <TableRow key={r.id} className="hover:bg-muted/40">
                    {showCheckbox && (
                      <TableCell>
                        <Checkbox checked={selected.has(r.id)} onCheckedChange={() => toggleOne(r.id)} />
                      </TableCell>
                    )}
                    <TableCell className="max-w-[220px] truncate font-medium text-foreground">
                      {r.client_name || <span className="text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{fmtPhone(r.phone)}</TableCell>
                    <TableCell><StatusBadge raw={r.status_cliente} /></TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-xs">{sourceLabel(r.source_queue)}</Badge>
                    </TableCell>
                    <TableCell className="text-center">
                      <Badge className="bg-rose-500/15 text-rose-300 border-rose-500/30 hover:bg-rose-500/15">
                        {r.error_count}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">{fmtDate(r.last_error_at)}</TableCell>
                    <TableCell className="text-xs text-rose-400 max-w-[240px] truncate" title={r.last_error_reason || ""}>
                      {r.last_error_reason || "—"}
                    </TableCell>
                    {tab === "resolved" && (
                      <TableCell className="text-xs text-emerald-400">{fmtDate(r.enriched_at)}</TableCell>
                    )}
                    <TableCell>
                      {r.enriched_at ? (
                        <Button size="sm" variant="ghost" onClick={() => doReopen(r.id)} className="h-7 gap-1 text-xs">
                          <RotateCcw className="h-3 w-3" /> Reabrir
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ScrollArea>
        )}

        {/* Pagination */}
        {filtered.length > 0 && (
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="text-xs text-muted-foreground">
              {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, filtered.length)} de {filtered.length}
            </div>
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                className="h-8 w-8 p-0"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="text-xs px-2 tabular-nums">
                {currentPage} / {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                className="h-8 w-8 p-0"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </Card>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Marcar como enriquecido</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <p className="text-muted-foreground">
              {selected.size} cliente(s) serão removidos do bloqueio e voltarão a receber disparos das campanhas.
              Confirme que o cadastro foi corrigido no IXC.
            </p>
            <Textarea
              placeholder="Nota opcional (ex: número atualizado no IXC, cliente confirmou por telefone…)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>Cancelar</Button>
            <Button
              onClick={doMark}
              disabled={markMut.isPending}
              className="bg-emerald-600 hover:bg-emerald-500 gap-1.5"
            >
              {markMut.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
