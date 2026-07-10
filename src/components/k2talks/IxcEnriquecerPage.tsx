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
import {
  Loader2, RefreshCw, Download, CheckCircle2, RotateCcw, Search,
  AlertTriangle, Database, PhoneOff,
} from "lucide-react";
import {
  useIxcEnriquecerList,
  useAbortedToday,
  useMarkEnriquecido,
  useReopenEnriquecer,
  useRunIngestNow,
  type IxcEnriquecerRow,
} from "@/hooks/useIxcEnriquecer";
import { toast } from "@/hooks/use-toast";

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

const sourceLabel = (s: string | null) => {
  const map: Record<string, string> = {
    renov_ia: "Renov_IA",
    lembrete_d1: "Lembrete D-1",
    k2cob: "K2Cob",
    sorte_ultima_chamada: "Sorte Última",
    retencao_final: "Retenção Final",
    winback: "Winback",
    atlas_piloto: "Atlas",
    whatsapp: "WhatsApp",
  };
  return map[s ?? ""] ?? (s ?? "—");
};

export default function IxcEnriquecerPage() {
  const [tab, setTab] = useState<"pending" | "resolved" | "all">("pending");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [note, setNote] = useState("");

  const { data: rows = [], isLoading, refetch, isFetching } = useIxcEnriquecerList(tab);
  const { data: aborted = [] } = useAbortedToday();
  const markMut = useMarkEnriquecido();
  const reopenMut = useReopenEnriquecer();
  const ingestMut = useRunIngestNow();

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    if (!s) return rows;
    return rows.filter((r) =>
      r.phone?.toLowerCase().includes(s) ||
      r.client_name?.toLowerCase().includes(s) ||
      r.ixc_client_id?.toLowerCase().includes(s) ||
      r.ixc_contract_id?.toLowerCase().includes(s),
    );
  }, [rows, search]);

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  };

  const toggleAll = () => {
    if (selected.size === filtered.length) setSelected(new Set());
    else setSelected(new Set(filtered.map((r) => r.id)));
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

  return (
    <div className="space-y-4">
      {/* KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <Card className="p-4 flex items-center gap-3 bg-rose-500/5 border-rose-500/20">
          <PhoneOff className="h-8 w-8 text-rose-400" />
          <div>
            <div className="text-xs text-muted-foreground">Base pendente (a enriquecer)</div>
            <div className="text-2xl font-semibold text-rose-300">{pendingCount}</div>
          </div>
        </Card>
        <Card className="p-4 flex items-center gap-3 bg-amber-500/5 border-amber-500/20">
          <AlertTriangle className="h-8 w-8 text-amber-400" />
          <div>
            <div className="text-xs text-muted-foreground">Disparos abortados hoje</div>
            <div className="text-2xl font-semibold text-amber-300">{aborted.length}</div>
          </div>
        </Card>
        <Card className="p-4 flex items-center gap-3 bg-sky-500/5 border-sky-500/20">
          <Database className="h-8 w-8 text-sky-400" />
          <div>
            <div className="text-xs text-muted-foreground">Total no filtro atual</div>
            <div className="text-2xl font-semibold text-sky-300">{filtered.length}</div>
          </div>
        </Card>
      </div>

      <Card className="p-4 space-y-3">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <Tabs value={tab} onValueChange={(v) => { setTab(v as any); setSelected(new Set()); }}>
            <TabsList>
              <TabsTrigger value="pending">Pendentes</TabsTrigger>
              <TabsTrigger value="resolved">Enriquecidos</TabsTrigger>
              <TabsTrigger value="all">Todos</TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="h-4 w-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Buscar telefone, nome, ID cliente/contrato…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 h-9"
            />
          </div>

          <div className="ml-auto flex items-center gap-2">
            {selected.size > 0 && tab !== "resolved" && (
              <Button
                size="sm"
                onClick={() => setConfirmOpen(true)}
                className="bg-emerald-600 hover:bg-emerald-500 gap-1.5"
              >
                <CheckCircle2 className="h-4 w-4" /> Marcar {selected.size} como enriquecido(s)
              </Button>
            )}
            <Button
              size="sm"
              onClick={exportXlsx}
              disabled={filtered.length === 0}
              className="gap-1.5 bg-sky-600 hover:bg-sky-500 text-white"
            >
              <Download className="h-4 w-4" /> Exportar XLSX
            </Button>
            <Button
              size="sm"
              onClick={doIngest}
              disabled={ingestMut.isPending}
              className="gap-1.5 bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              {ingestMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Database className="h-4 w-4" />}
              Sincronizar agora
            </Button>
            <Button variant="ghost" size="sm" onClick={() => refetch()} disabled={isFetching}>
              {isFetching ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            </Button>
          </div>
        </div>

        <ScrollArea className="h-[65vh] rounded border">
          <Table>
            <TableHeader className="sticky top-0 bg-background z-10">
              <TableRow>
                {tab !== "resolved" && (
                  <TableHead className="w-10">
                    <Checkbox
                      checked={filtered.length > 0 && selected.size === filtered.length}
                      onCheckedChange={toggleAll}
                    />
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
              {!isLoading && filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={10} className="text-center text-muted-foreground py-10">
                    {tab === "pending" ? "Nenhum cliente pendente de enriquecimento 🎉" : "Nenhum registro."}
                  </TableCell>
                </TableRow>
              )}
              {filtered.map((r) => (
                <TableRow key={r.id} className="hover:bg-muted/40">
                  {tab !== "resolved" && (
                    <TableCell>
                      <Checkbox
                        checked={selected.has(r.id)}
                        onCheckedChange={() => toggleOne(r.id)}
                      />
                    </TableCell>
                  )}
                  <TableCell className="max-w-[220px] truncate font-medium">
                    {r.client_name || <span className="text-muted-foreground">—</span>}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{fmtPhone(r.phone)}</TableCell>
                  <TableCell>
                    {(() => {
                      const raw = (r.status_cliente ?? "").trim();
                      if (!raw) return <span className="text-xs text-muted-foreground">—</span>;
                      const s = raw.toUpperCase();
                      const isAtivo = s === "S" || s === "A" || /ATIV/.test(s);
                      const isInativo = s === "N" || s === "I" || /INATIV|CANCEL|DESATIV/.test(s);
                      const cls = isAtivo
                        ? "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                        : isInativo
                        ? "bg-slate-500/20 text-slate-300 border-slate-500/40"
                        : "bg-amber-500/15 text-amber-300 border-amber-500/30";
                      const label = isAtivo ? "Ativo" : isInativo ? "Inativo" : raw;
                      return <Badge variant="outline" className={`text-xs ${cls}`}>{label}</Badge>;
                    })()}
                  </TableCell>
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
