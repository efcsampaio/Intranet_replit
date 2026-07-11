// AdminKommo — painel espelho Kommo dentro do CRM.
// Visualização em tabela: nome, telefone, canal, data de contato, status IXC.
import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { useKommoOpportunities, useKommoKpis, useKommoLastSync, runKommoPollNow, updateOpportunityStatus } from "@/hooks/useKommo";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { RefreshCw, MessageCircle, Instagram, Facebook, Users, Flame, Handshake, Trophy, XCircle, Clock, CheckCircle2, Search, CalendarIcon, X, Rocket } from "lucide-react";
import { KommoPilotDialog } from "./KommoPilotDialog";

const STATUS_OPTIONS = [
  { key: "novo", label: "Novo" },
  { key: "aquecendo", label: "Aquecendo" },
  { key: "qualificado", label: "Qualificado" },
  { key: "pronto_para_venda", label: "Pronto p/ venda" },
  { key: "handoff", label: "Handoff" },
  { key: "vendido", label: "Vendido" },
  { key: "reabordar", label: "Reabordar" },
  { key: "perdido", label: "Perdido" },
];

const STATUS_COLOR: Record<string, string> = {
  novo: "bg-slate-500/20 text-slate-200",
  aquecendo: "bg-amber-500/20 text-amber-200",
  qualificado: "bg-cyan-500/20 text-cyan-200",
  pronto_para_venda: "bg-emerald-500/20 text-emerald-200",
  handoff: "bg-violet-500/20 text-violet-200",
  vendido: "bg-green-600/20 text-green-200",
  reabordar: "bg-blue-500/20 text-blue-200",
  perdido: "bg-red-500/20 text-red-200",
};

function channelIcon(ch: string | null | undefined) {
  if (ch === "whatsapp") return <MessageCircle className="h-3.5 w-3.5 text-emerald-400" />;
  if (ch === "instagram") return <Instagram className="h-3.5 w-3.5 text-pink-400" />;
  if (ch === "facebook") return <Facebook className="h-3.5 w-3.5 text-blue-400" />;
  return <MessageCircle className="h-3.5 w-3.5 text-slate-500" />;
}

function normName(s: string | null | undefined) {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

function lastDigits(s: string | null | undefined, n = 9) {
  const d = (s ?? "").replace(/\D+/g, "");
  return d.length >= n ? d.slice(-n) : d;
}

function formatPhone(raw: string | null | undefined) {
  const d = (raw ?? "").replace(/\D+/g, "");
  if (d.length === 13 && d.startsWith("55")) {
    return `+55 (${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  }
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return raw ?? "—";
}

interface IxcMatch {
  id_cliente: number;
  nome: string;
  status_cliente: string | null;
  status_internet: string | null;
  cidade: string | null;
}

export function AdminKommo() {
  const [channelFilter, setChannelFilter] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [ixcFilter, setIxcFilter] = useState<"all" | "cliente" | "novo">("all");
  const [dateFrom, setDateFrom] = useState<Date | undefined>();
  const [dateTo, setDateTo] = useState<Date | undefined>();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 20;
  const dateFromIso = useMemo(() => (dateFrom ? new Date(dateFrom.getFullYear(), dateFrom.getMonth(), dateFrom.getDate()).toISOString() : null), [dateFrom]);
  const dateToIso = useMemo(() => (dateTo ? new Date(dateTo.getFullYear(), dateTo.getMonth(), dateTo.getDate(), 23, 59, 59, 999).toISOString() : null), [dateTo]);
  const { rows, loading, reload } = useKommoOpportunities({ channel: channelFilter, dateFrom: dateFromIso, dateTo: dateToIso });
  const { kpis, reload: reloadKpis } = useKommoKpis();
  const { run, reload: reloadRun } = useKommoLastSync();
  const [syncing, setSyncing] = useState(false);
  const [ixcByName, setIxcByName] = useState<Record<string, IxcMatch>>({});
  const [busyRow, setBusyRow] = useState<string | null>(null);
  const [pilotOpen, setPilotOpen] = useState(false);

  // Match against clientes_ixc by normalized name via RPC.
  useEffect(() => {
    if (rows.length === 0) return;
    const names = Array.from(
      new Set(
        rows
          .map((r) => (r.contact?.name ?? r.lead?.name ?? "").trim())
          .filter(Boolean),
      ),
    );
    if (names.length === 0) return;
    (async () => {
      const { data, error } = await (supabase as any).rpc("match_ixc_by_names", { names });
      if (error) { console.error("[AdminKommo] match_ixc_by_names:", error); return; }
      const map: Record<string, IxcMatch> = {};
      (data ?? []).forEach((c: any) => { map[c.match_key] = c; });
      setIxcByName(map);
    })();
  }, [rows]);

  const filtered = useMemo(() => {
    const q = normName(search);
    const qDigits = lastDigits(search);
    return rows.filter((r) => {
      if (statusFilter && r.status_elis !== statusFilter) return false;
      if (ixcFilter !== "all") {
        const k = normName(r.contact?.name ?? r.lead?.name ?? "");
        const isClient = !!(k && ixcByName[k]);
        if (ixcFilter === "cliente" && !isClient) return false;
        if (ixcFilter === "novo" && isClient) return false;
      }
      if (!q && !qDigits) return true;
      const name = normName(r.contact?.name ?? r.lead?.name ?? "");
      const phone = lastDigits(r.contact?.phone ?? r.contact?.phone_e164 ?? "");
      return (q && name.includes(q)) || (qDigits.length >= 4 && phone.includes(qDigits));
    });
  }, [rows, statusFilter, ixcFilter, ixcByName, search]);

  // Reset page when filters change
  useEffect(() => { setPage(1); }, [statusFilter, ixcFilter, channelFilter, search, dateFromIso, dateToIso]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginated = useMemo(
    () => filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
    [filtered, currentPage],
  );

  const syncNow = async () => {
    setSyncing(true);
    try {
      const res = await runKommoPollNow();
      toast({
        title: "Sincronização concluída",
        description: `${(res as any).fetched ?? 0} leads (${(res as any).inserted ?? 0} novos, ${(res as any).updated ?? 0} atualizados)`,
      });
      reload(); reloadKpis(); reloadRun();
    } catch (e) {
      toast({ title: "Falha na sincronização", description: (e as Error).message, variant: "destructive" });
    } finally {
      setSyncing(false);
    }
  };

  const changeStatus = async (id: string, newStatus: string) => {
    setBusyRow(id);
    try {
      await updateOpportunityStatus(id, newStatus);
      toast({ title: "Status atualizado", description: `→ ${newStatus}` });
      reload(); reloadKpis();
    } catch (e) {
      toast({ title: "Erro", description: (e as Error).message, variant: "destructive" });
    } finally {
      setBusyRow(null);
    }
  };

  const kpiCards = [
    { label: "Total ativas", value: kpis.total, icon: Users, color: "text-slate-200" },
    { label: "Novas hoje", value: kpis.novos_hoje, icon: Flame, color: "text-amber-300" },
    { label: "Prontas p/ venda", value: kpis.pronto_para_venda, icon: Trophy, color: "text-emerald-300" },
    { label: "Em handoff", value: kpis.handoff, icon: Handshake, color: "text-violet-300" },
    { label: "Perdidas", value: kpis.perdido, icon: XCircle, color: "text-red-300" },
  ];

  const jaClientes = filtered.filter((r) => {
    const k = normName(r.contact?.name ?? r.lead?.name ?? "");
    return k && ixcByName[k];
  }).length;

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Header */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg md:text-xl font-semibold text-slate-100">Kommo — Oportunidades</h2>
            <p className="text-xs md:text-sm text-slate-400">
              Espelho dos leads Kommo (WhatsApp, Facebook, Instagram) — cruzados com a base do IXC.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 w-full md:w-auto">
            <Button onClick={syncNow} disabled={syncing} size="sm" variant="outline" className="gap-2 flex-1 md:flex-initial">
              <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
              Sincronizar
            </Button>
            <Button onClick={() => setPilotOpen(true)} size="sm" className="gap-2 bg-emerald-600 hover:bg-emerald-500 flex-1 md:flex-initial">
              <Rocket className="h-4 w-4" />
              <span className="md:hidden">Piloto</span>
              <span className="hidden md:inline">Iniciar piloto Kommo</span>
            </Button>
          </div>
        </div>

        {/* Filtros */}
        <div className="flex flex-wrap gap-2">
          <div className="relative w-full md:w-[220px]">
            <Search className="h-4 w-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar nome ou telefone"
              className="pl-8 h-9 w-full"
            />
          </div>
          <Select value={channelFilter ?? "all"} onValueChange={(v) => setChannelFilter(v === "all" ? null : v)}>
            <SelectTrigger className="w-[calc(50%-0.25rem)] md:w-[140px] h-9"><SelectValue placeholder="Canal" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos canais</SelectItem>
              <SelectItem value="whatsapp">WhatsApp</SelectItem>
              <SelectItem value="facebook">Facebook</SelectItem>
              <SelectItem value="instagram">Instagram</SelectItem>
            </SelectContent>
          </Select>
          <Select value={statusFilter ?? "all"} onValueChange={(v) => setStatusFilter(v === "all" ? null : v)}>
            <SelectTrigger className="w-[calc(50%-0.25rem)] md:w-[150px] h-9"><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos status</SelectItem>
              {STATUS_OPTIONS.map((s) => (
                <SelectItem key={s.key} value={s.key}>{s.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={ixcFilter} onValueChange={(v) => setIxcFilter(v as "all" | "cliente" | "novo")}>
            <SelectTrigger className="w-[calc(50%-0.25rem)] md:w-[150px] h-9"><SelectValue placeholder="IXC" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos (IXC)</SelectItem>
              <SelectItem value="cliente">Já é cliente</SelectItem>
              <SelectItem value="novo">Não é cliente</SelectItem>
            </SelectContent>
          </Select>
          <div className="flex gap-2 w-[calc(50%-0.25rem)] md:w-auto">
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className={cn("h-9 gap-2 font-normal flex-1 md:flex-initial", !dateFrom && "text-slate-400")}>
                  <CalendarIcon className="h-4 w-4" />
                  {dateFrom ? format(dateFrom, "dd/MM/yy", { locale: ptBR }) : "De"}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar mode="single" selected={dateFrom} onSelect={setDateFrom} initialFocus locale={ptBR} className={cn("p-3 pointer-events-auto")} />
              </PopoverContent>
            </Popover>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className={cn("h-9 gap-2 font-normal flex-1 md:flex-initial", !dateTo && "text-slate-400")}>
                  <CalendarIcon className="h-4 w-4" />
                  {dateTo ? format(dateTo, "dd/MM/yy", { locale: ptBR }) : "Até"}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar mode="single" selected={dateTo} onSelect={setDateTo} initialFocus locale={ptBR} className={cn("p-3 pointer-events-auto")} />
              </PopoverContent>
            </Popover>
            {(dateFrom || dateTo) && (
              <Button variant="ghost" size="sm" className="h-9 px-2 text-slate-400" onClick={() => { setDateFrom(undefined); setDateTo(undefined); }}>
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </div>
      <KommoPilotDialog open={pilotOpen} onOpenChange={setPilotOpen} />

      {/* KPIs */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 md:gap-3">
        {kpiCards.map(({ label, value, icon: Icon, color }) => (
          <Card key={label} className="p-3 md:p-4 bg-slate-900/60 border-white/10">
            <div className="flex items-center gap-1.5 text-[10px] md:text-xs text-slate-400 mb-1">
              <Icon className={`h-3.5 w-3.5 md:h-4 md:w-4 ${color}`} />
              <span className="truncate">{label}</span>
            </div>
            <div className={`text-xl md:text-2xl font-semibold ${color}`}>{value}</div>
          </Card>
        ))}
        <Card className="p-3 md:p-4 bg-slate-900/60 border-white/10">
          <div className="flex items-center gap-1.5 text-[10px] md:text-xs text-slate-400 mb-1">
            <CheckCircle2 className="h-3.5 w-3.5 md:h-4 md:w-4 text-emerald-300" />
            <span className="truncate">Já cliente IXC</span>
          </div>
          <div className="text-xl md:text-2xl font-semibold text-emerald-300">{jaClientes}</div>
        </Card>
      </div>


      {/* Last sync */}
      {run && (
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <Clock className="h-3.5 w-3.5" />
          Última sync: {new Date(run.started_at).toLocaleString("pt-BR")}
          <Badge variant="outline" className={run.status === "ok" ? "border-emerald-500/40 text-emerald-300" : "border-red-500/40 text-red-300"}>
            {run.status}
          </Badge>
          {run.status === "ok" && (
            <span>· {run.fetched} leads ({run.inserted} novos, {run.updated} atualizados)</span>
          )}
          {run.error_msg && <span className="text-red-300">· {run.error_msg}</span>}
        </div>
      )}

      {/* Tabela / Cards */}
      <Card className="bg-slate-900/40 border-white/10 overflow-hidden">
        {loading ? (
          <div className="text-center py-12 text-slate-400">Carregando…</div>
        ) : filtered.length === 0 ? (
          <div className="text-center py-12">
            <Users className="h-12 w-12 mx-auto mb-3 text-slate-600" />
            <div className="text-slate-300 font-medium mb-1">Nenhuma oportunidade</div>
            <div className="text-sm text-slate-500">
              Clique em <b>Sincronizar</b> para puxar leads do Kommo.
            </div>
          </div>
        ) : (
          <>
            {/* Mobile: card list */}
            <div className="md:hidden divide-y divide-white/5">
              {paginated.map((r) => {
                const name = r.contact?.name ?? r.lead?.name ?? `Lead #${r.lead_id}`;
                const phone = r.contact?.phone ?? r.contact?.phone_e164 ?? null;
                const dt = new Date(r.first_seen_at);
                const key = normName(name);
                const ixc = key ? ixcByName[key] : null;
                const price = r.lead?.price ? `R$ ${Number(r.lead.price).toLocaleString("pt-BR")}` : null;
                return (
                  <div key={r.id} className="p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-[10px] text-slate-400 uppercase mb-0.5">
                          {channelIcon(r.channel)}
                          <span>{r.channel ?? "—"}</span>
                          <span className="text-slate-600">·</span>
                          <span>{dt.toLocaleDateString("pt-BR")}</span>
                        </div>
                        <div className="text-sm text-slate-100 font-medium truncate">{name}</div>
                        <div className="text-xs text-slate-400 font-mono mt-0.5">{formatPhone(phone)}</div>
                      </div>
                      {ixc ? (
                        <Badge className="bg-emerald-500/20 text-emerald-200 border-emerald-500/30 gap-1 shrink-0">
                          <CheckCircle2 className="h-3 w-3" /> Cliente
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="border-slate-600/50 text-slate-400 shrink-0">Novo</Badge>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs text-emerald-300">{price ?? <span className="text-slate-600">Sem valor</span>}</div>
                      <Select
                        disabled={busyRow === r.id}
                        value={r.status_elis}
                        onValueChange={(v) => changeStatus(r.id, v)}
                      >
                        <SelectTrigger className={`h-8 text-xs w-[150px] ${STATUS_COLOR[r.status_elis] ?? ""}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {STATUS_OPTIONS.map((s) => (
                            <SelectItem key={s.key} value={s.key} className="text-xs">{s.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop / tablet: tabela */}
            <div className="hidden md:block overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow className="border-white/10 hover:bg-transparent">
                    <TableHead className="text-slate-400">Canal</TableHead>
                    <TableHead className="text-slate-400">Nome</TableHead>
                    <TableHead className="text-slate-400">Telefone</TableHead>
                    <TableHead className="text-slate-400">Data de contato</TableHead>
                    <TableHead className="text-slate-400">IXC</TableHead>
                    <TableHead className="text-slate-400">Valor</TableHead>
                    <TableHead className="text-slate-400 text-right">Status Elis</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginated.map((r) => {
                    const name = r.contact?.name ?? r.lead?.name ?? `Lead #${r.lead_id}`;
                    const phone = r.contact?.phone ?? r.contact?.phone_e164 ?? null;
                    const dt = new Date(r.first_seen_at);
                    const key = normName(name);
                    const ixc = key ? ixcByName[key] : null;
                    const price = r.lead?.price ? `R$ ${Number(r.lead.price).toLocaleString("pt-BR")}` : "—";
                    return (
                      <TableRow key={r.id} className="border-white/5 hover:bg-white/[0.02]">
                        <TableCell>
                          <div className="flex items-center gap-1.5 text-xs text-slate-300">
                            {channelIcon(r.channel)}
                            <span className="capitalize">{r.channel ?? "—"}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-sm text-slate-100 font-medium max-w-[260px] truncate">{name}</TableCell>
                        <TableCell className="text-sm text-slate-300 font-mono">{formatPhone(phone)}</TableCell>
                        <TableCell className="text-xs text-slate-400 whitespace-nowrap">
                          {dt.toLocaleDateString("pt-BR")} <span className="text-slate-600">{dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                        </TableCell>
                        <TableCell>
                          {ixc ? (
                            <Badge className="bg-emerald-500/20 text-emerald-200 border-emerald-500/30 gap-1">
                              <CheckCircle2 className="h-3 w-3" />
                              Já é cliente
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="border-slate-600/50 text-slate-400">Novo</Badge>
                          )}
                          {ixc && (
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              #{ixc.id_cliente} · {ixc.status_cliente ?? "—"}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-emerald-300">{price}</TableCell>
                        <TableCell className="text-right">
                          <Select
                            disabled={busyRow === r.id}
                            value={r.status_elis}
                            onValueChange={(v) => changeStatus(r.id, v)}
                          >
                            <SelectTrigger className={`h-8 text-xs w-[140px] ml-auto ${STATUS_COLOR[r.status_elis] ?? ""}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {STATUS_OPTIONS.map((s) => (
                                <SelectItem key={s.key} value={s.key} className="text-xs">{s.label}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </Card>
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-slate-500">
        <div>
          Mostrando {paginated.length > 0 ? (currentPage - 1) * PAGE_SIZE + 1 : 0}
          –{(currentPage - 1) * PAGE_SIZE + paginated.length} de {filtered.length}
          {filtered.length !== rows.length && <span className="text-slate-600"> (filtrado de {rows.length})</span>}
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
          <Button
            variant="outline"
            size="sm"
            className="h-8"
            disabled={currentPage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Anterior
          </Button>
          <span className="text-slate-400">
            Página <b className="text-slate-200">{currentPage}</b> de {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            className="h-8"
            disabled={currentPage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Próxima
          </Button>
        </div>
      </div>

    </div>
  );
}

export default AdminKommo;
