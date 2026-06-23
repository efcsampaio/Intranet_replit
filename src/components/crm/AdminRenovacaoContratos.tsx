import { useState, useMemo } from "react";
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
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from "@/components/ui/sheet";
import {
  Tabs, TabsList, TabsTrigger,
} from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  AlarmClock, AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight,
  Clock3, MessageCircle, RefreshCcw, Search, Send, TimerReset, User,
  CalendarClock, MapPin, Phone, FileSignature, Sparkles, PhoneCall,
} from "lucide-react";
import { toast } from "sonner";
import {
  useRenovacaoKpis, useRenovacaoList, useUpdateRenovacao,
  triggerRenovacaoSync, sendRenovacaoWhatsApp, enrichRenovacaoPhone,
  triggerRenovacaoBulkPilot,
  type RenovacaoBucket, type RenovacaoRow, type RenovacaoStatusNegociacao,
} from "@/hooks/useRenovacaoContratos";
import { RenovacaoHero } from "./RenovacaoHero";
import { RenovacaoBucketChartsModal } from "./RenovacaoBucketChartsModal";
import { RenovacaoOutreachKpis } from "./RenovacaoOutreachKpis";

const PAGE_SIZE = 25;

const BUCKET_META: Record<RenovacaoBucket, { label: string; color: string; icon: any; description: string }> = {
  vencido: { label: "Vencidos", color: "from-red-500/30 to-red-700/10 border-red-500/40 text-red-300", icon: AlertTriangle, description: "Já passaram do vencimento" },
  vence_30d: { label: "Vencem em 30d", color: "from-amber-500/30 to-amber-700/10 border-amber-500/40 text-amber-300", icon: AlarmClock, description: "Urgência alta" },
  vence_60d: { label: "Vencem em 60d", color: "from-yellow-500/25 to-yellow-700/10 border-yellow-500/30 text-yellow-200", icon: Clock3, description: "Janela ideal de contato" },
  vence_90d: { label: "Vencem em 90d", color: "from-cyan-500/25 to-cyan-700/10 border-cyan-500/40 text-cyan-300", icon: TimerReset, description: "Preparar abordagem" },
  acima_90d: { label: "Acima de 90d", color: "from-emerald-500/20 to-emerald-700/10 border-emerald-500/30 text-emerald-300", icon: CheckCircle2, description: "Sem urgência" },
  sem_vencimento: { label: "Sem data", color: "from-slate-500/20 to-slate-700/10 border-slate-500/30 text-slate-300", icon: FileSignature, description: "Sem data definida" },
};

const STATUS_META: Record<RenovacaoStatusNegociacao, { label: string; color: string }> = {
  pendente: { label: "Pendente", color: "bg-slate-500/15 text-slate-300 border-slate-500/30" },
  em_negociacao: { label: "Em negociação", color: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  renovado: { label: "Renovado", color: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30" },
  recusou_renovar: { label: "Recusou", color: "bg-red-500/15 text-red-300 border-red-500/30" },
  perdido: { label: "Perdido", color: "bg-zinc-500/15 text-zinc-300 border-zinc-500/30" },
};

function formatPhone(p?: string | null): string {
  if (!p) return "—";
  const d = p.replace(/\D/g, "");
  if (d.length === 13) return `+${d.slice(0,2)} (${d.slice(2,4)}) ${d.slice(4,9)}-${d.slice(9)}`;
  if (d.length === 11) return `(${d.slice(0,2)}) ${d.slice(2,7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0,2)}) ${d.slice(2,6)}-${d.slice(6)}`;
  return p;
}

function formatDate(d?: string | null): string {
  if (!d) return "—";
  const [y, m, day] = d.split("-");
  if (!y) return d;
  return `${day}/${m}/${y}`;
}

function diasLabel(n: number | null): { text: string; color: string } {
  if (n == null) return { text: "—", color: "text-slate-400" };
  if (n < 0) return { text: `Venceu há ${Math.abs(n)}d`, color: "text-red-400 font-medium" };
  if (n === 0) return { text: "Vence hoje", color: "text-red-300 font-medium" };
  if (n <= 30) return { text: `${n}d`, color: "text-amber-300 font-medium" };
  if (n <= 60) return { text: `${n}d`, color: "text-yellow-200" };
  if (n <= 90) return { text: `${n}d`, color: "text-cyan-300" };
  return { text: `${n}d`, color: "text-slate-300" };
}

function defaultMessage(row: RenovacaoRow): string {
  const nome = (row.cliente_nome || "").split(" ")[0] || "tudo bem";
  const plano = row.plano_nome ? ` do plano ${row.plano_nome.trim()}` : "";
  const dias = row.dias_para_vencer;
  let urgencia = "";
  if (dias != null) {
    if (dias < 0) urgencia = `Seu contrato${plano} venceu há ${Math.abs(dias)} dias.`;
    else if (dias <= 30) urgencia = `Seu contrato${plano} vence em ${dias} dias.`;
    else urgencia = `Seu contrato${plano} vence em ${dias} dias e queremos garantir as melhores condições pra você.`;
  } else {
    urgencia = `Estamos revisando seu contrato${plano} e queremos cuidar da sua renovação.`;
  }
  return `Olá ${nome}, aqui é a Cecilia da K2 Network. ${urgencia} Posso te apresentar as condições especiais de renovação? 💙`;
}

export function AdminRenovacaoContratos() {
  const [bucket, setBucket] = useState<RenovacaoBucket | "todos">("todos");
  const [status, setStatus] = useState<RenovacaoStatusNegociacao | "todos">("todos");
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [cidade, setCidade] = useState("");
  const [plano, setPlano] = useState("");
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<"vence_asc" | "vence_desc" | "recente">("vence_asc");
  const [selected, setSelected] = useState<RenovacaoRow | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [pilotRunning, setPilotRunning] = useState(false);
  const [chartBucket, setChartBucket] = useState<RenovacaoBucket | null>(null);

  const filters = useMemo(() => ({
    bucket, status, search, cidade, plano, page, pageSize: PAGE_SIZE, sort,
  }), [bucket, status, search, cidade, plano, page, sort]);

  const { data: kpis, isLoading: kpisLoading, refetch: refetchKpis } = useRenovacaoKpis();
  const { data: list, isLoading: listLoading, refetch: refetchList } = useRenovacaoList(filters);

  async function handleSync(mode: "full" | "delta" = "delta") {
    setSyncing(true);
    try {
      const res = await triggerRenovacaoSync(mode);
      toast.success(
        `Sync ${mode} OK · ${res?.upserted ?? 0} contratos atualizados${res?.incompleto ? " (incompleto — chame novamente)" : ""}`,
      );
      refetchKpis();
      refetchList();
    } catch (e: any) {
      toast.error(`Falha no sync: ${e?.message ?? e}`);
    } finally {
      setSyncing(false);
    }
  }

  async function handlePiloto200(dryRun: boolean) {
    if (!dryRun && !window.confirm("Confirma disparar o piloto de 50 mensagens para '200 MEGAS'?\n\nVai enviar via WhatsApp Cecilia, throttle de 3s entre cada. Sem volta.")) {
      return;
    }
    setPilotRunning(true);
    try {
      const res = await triggerRenovacaoBulkPilot({
        plano_nome: "200 MEGAS",
        limit: 50,
        dry_run: dryRun,
        throttle_ms: 3000,
      });
      if (dryRun) {
        toast.success(`Dry-run · pool ${res.pool_size}, já enviados hoje ${res.ja_enviados_hoje}, sortearia ${res.escolhidos ?? 0}`);
      } else {
        toast.success(`Piloto iniciado · ${res.attempted} disparos · ETA ${res.eta_seconds}s`);
      }
      refetchKpis();
    } catch (e: any) {
      toast.error(`Falha no piloto: ${e?.message ?? e}`);
    } finally {
      setPilotRunning(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil((list?.total ?? 0) / PAGE_SIZE));

  return (
    <div className="space-y-6">
      {/* Hero foguete com KPIs reais sobrepostos */}
      <RenovacaoHero
        kpis={kpis}
        loading={kpisLoading}
        activeBucket={bucket}
        onSelectBucket={(b) => { setBucket(b); setPage(0); setChartBucket(b); }}
      />

      {/* Ações de sync */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-slate-400">
          <Sparkles className="h-4 w-4 text-k2-cyan" />
          Base sincronizada do IXC. Clique em uma fase do foguete para filtrar a tabela abaixo.
          {bucket !== "todos" && (
            <Button variant="link" size="sm" className="h-auto p-0 ml-2 text-k2-cyan" onClick={() => { setBucket("todos"); setPage(0); }}>
              Limpar filtro
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => handlePiloto200(true)} disabled={pilotRunning} className="gap-2 border-cyan-500/30 hover:border-cyan-500/60 text-cyan-200">
            <Sparkles className={`h-4 w-4 ${pilotRunning ? "animate-pulse" : ""}`} />
            Prévia piloto 200MB
          </Button>
          <Button onClick={() => handlePiloto200(false)} disabled={pilotRunning} className="gap-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold shadow-lg shadow-emerald-500/30">
            <Send className={`h-4 w-4 ${pilotRunning ? "animate-pulse" : ""}`} />
            Disparar piloto 50× (200MB)
          </Button>
          <Button variant="outline" onClick={() => handleSync("delta")} disabled={syncing} className="gap-2">
            <RefreshCcw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
            Sync incremental
          </Button>
          <Button variant="outline" onClick={() => handleSync("full")} disabled={syncing} className="gap-2 border-amber-500/30 hover:border-amber-500/60">
            <RefreshCcw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
            Sync completo
          </Button>
        </div>
      </div>


      {/* Filtros */}
      <Card className="bg-slate-900/60 border-white/10 p-4">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <div className="md:col-span-2 relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
            <Input
              placeholder="Buscar por nome, telefone ou contrato…"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { setSearch(searchInput); setPage(0); } }}
              className="pl-9 bg-slate-950/60 border-white/10"
            />
          </div>
          <Input
            placeholder="Cidade"
            value={cidade}
            onChange={(e) => { setCidade(e.target.value); setPage(0); }}
            className="bg-slate-950/60 border-white/10"
          />
          <Input
            placeholder="Plano"
            value={plano}
            onChange={(e) => { setPlano(e.target.value); setPage(0); }}
            className="bg-slate-950/60 border-white/10"
          />
          <Select value={status} onValueChange={(v) => { setStatus(v as any); setPage(0); }}>
            <SelectTrigger className="bg-slate-950/60 border-white/10">
              <SelectValue placeholder="Status negociação" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os status</SelectItem>
              {(Object.keys(STATUS_META) as RenovacaoStatusNegociacao[]).map((s) => (
                <SelectItem key={s} value={s}>{STATUS_META[s].label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 mt-3">
          <Tabs value={sort} onValueChange={(v) => setSort(v as any)}>
            <TabsList className="bg-slate-950/60 border border-white/10">
              <TabsTrigger value="vence_asc">Mais próximos do vencimento</TabsTrigger>
              <TabsTrigger value="vence_desc">Mais distantes</TabsTrigger>
              <TabsTrigger value="recente">Contato recente</TabsTrigger>
            </TabsList>
          </Tabs>
          <Button variant="ghost" size="sm" onClick={() => {
            setBucket("todos"); setStatus("todos"); setSearch(""); setSearchInput("");
            setCidade(""); setPlano(""); setPage(0);
          }}>
            Limpar filtros
          </Button>
        </div>
      </Card>

      {/* KPIs de disparos da campanha (persona Cecilia) */}
      <RenovacaoOutreachKpis />

      {/* Tabela */}
      <Card className="bg-slate-900/60 border-white/10 overflow-hidden">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="border-white/10 hover:bg-transparent">
                <TableHead className="text-slate-400">Cliente</TableHead>
                <TableHead className="text-slate-400">Plano</TableHead>
                <TableHead className="text-slate-400">Cidade</TableHead>
                <TableHead className="text-slate-400">Vence em</TableHead>
                <TableHead className="text-slate-400">Dias</TableHead>
                <TableHead className="text-slate-400">Status</TableHead>
                <TableHead className="text-slate-400 text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {listLoading && (
                <TableRow><TableCell colSpan={7} className="text-center py-8 text-slate-500">Carregando…</TableCell></TableRow>
              )}
              {!listLoading && (list?.rows.length ?? 0) === 0 && (
                <TableRow><TableCell colSpan={7} className="text-center py-12 text-slate-500">
                  Nenhum contrato encontrado. {(kpis?.total ?? 0) === 0 && "Rode um Sync completo para popular a base."}
                </TableCell></TableRow>
              )}
              {list?.rows.map((row) => {
                const d = diasLabel(row.dias_para_vencer);
                return (
                  <TableRow
                    key={row.id}
                    className="border-white/5 hover:bg-white/5 cursor-pointer"
                    onClick={() => setSelected(row)}
                  >
                    <TableCell>
                      <div className="font-medium text-slate-100 truncate max-w-[220px]">{row.cliente_nome ?? "—"}</div>
                      <div className="text-xs text-slate-500">{formatPhone(row.cliente_telefone)}</div>
                    </TableCell>
                    <TableCell className="text-slate-300 text-sm truncate max-w-[180px]">{row.plano_nome ?? "—"}</TableCell>
                    <TableCell className="text-slate-400 text-sm">{row.cliente_cidade ?? "—"}</TableCell>
                    <TableCell className="text-slate-300 text-sm tabular-nums">{formatDate(row.data_renovacao_efetiva)}</TableCell>
                    <TableCell className={`text-sm tabular-nums ${d.color}`}>{d.text}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={STATUS_META[row.status_negociacao].color}>
                        {STATUS_META[row.status_negociacao].label}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={(e) => { e.stopPropagation(); setSelected(row); }}
                        className="gap-1 text-k2-cyan hover:text-k2-cyan hover:bg-k2-cyan/10"
                      >
                        <MessageCircle className="h-4 w-4" /> Abrir
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        {/* Paginação */}
        <div className="flex items-center justify-between p-4 border-t border-white/10">
          <div className="text-xs text-slate-500">
            {list?.total != null ? `${(page * PAGE_SIZE + 1).toLocaleString("pt-BR")}–${Math.min((page + 1) * PAGE_SIZE, list.total).toLocaleString("pt-BR")} de ${list.total.toLocaleString("pt-BR")}` : ""}
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="text-sm text-slate-400 tabular-nums px-2">{page + 1} / {totalPages}</span>
            <Button variant="outline" size="sm" disabled={page + 1 >= totalPages} onClick={() => setPage((p) => p + 1)}>
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </Card>

      <RenovacaoDetailSheet row={selected} onClose={() => setSelected(null)} />
      <RenovacaoBucketChartsModal
        open={chartBucket !== null}
        onOpenChange={(v) => { if (!v) setChartBucket(null); }}
        bucket={chartBucket}
      />
    </div>
  );
}

function RenovacaoDetailSheet({ row, onClose }: { row: RenovacaoRow | null; onClose: () => void }) {
  const update = useUpdateRenovacao();
  const [text, setText] = useState("");
  const [obs, setObs] = useState("");
  const [statusEdit, setStatusEdit] = useState<RenovacaoStatusNegociacao | "">("");
  const [sending, setSending] = useState(false);

  // Reset on row change
  useMemo(() => {
    if (row) {
      setText(defaultMessage(row));
      setObs(row.observacoes ?? "");
      setStatusEdit(row.status_negociacao);
    }
  }, [row?.id]);

  if (!row) return null;
  const d = diasLabel(row.dias_para_vencer);

  async function handleSend() {
    if (!row) return;
    if (!text.trim()) { toast.error("Mensagem vazia"); return; }
    setSending(true);
    try {
      const res = await sendRenovacaoWhatsApp({ renovacao_id: row.id, text });
      if (res?.ok) toast.success("Mensagem enviada com sucesso");
      else toast.error(`Falha: ${res?.error ?? "erro desconhecido"}`);
    } catch (e: any) {
      toast.error(e?.message ?? "Falha no envio");
    } finally {
      setSending(false);
    }
  }

  async function handleSave() {
    if (!row) return;
    try {
      await update.mutateAsync({
        id: row.id,
        status_negociacao: (statusEdit || row.status_negociacao) as RenovacaoStatusNegociacao,
        observacoes: obs || null,
      });
      toast.success("Atualizado");
      onClose();
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao salvar");
    }
  }

  return (
    <Sheet open={!!row} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent className="bg-slate-950 border-white/10 text-slate-100 w-full sm:max-w-xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="text-slate-100 flex items-center gap-2">
            <User className="h-5 w-5 text-k2-cyan" />
            {row.cliente_nome ?? "—"}
          </SheetTitle>
          <SheetDescription className="text-slate-400">
            Contrato IXC #{row.ixc_contrato_id} · Cliente #{row.ixc_cliente_id ?? "—"}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-5 space-y-5">
          {/* Resumo */}
          <div className="grid grid-cols-2 gap-3">
            <InfoCell icon={Phone} label="Telefone" value={formatPhone(row.cliente_telefone)} />
            <InfoCell icon={FileSignature} label="Plano" value={row.plano_nome ?? "—"} />
            <InfoCell icon={MapPin} label="Cidade / Bairro" value={[row.cliente_cidade, row.cliente_bairro].filter(Boolean).join(" / ") || "—"} />
            <InfoCell icon={CalendarClock} label="Ativação" value={formatDate(row.data_ativacao)} />
            <InfoCell icon={CalendarClock} label="Vence em" value={formatDate(row.data_renovacao_efetiva)} />
            <InfoCell icon={AlarmClock} label="Dias para vencer" value={d.text} valueClass={d.color} />
          </div>

          {row.cliente_endereco && (
            <div className="text-xs text-slate-400 bg-slate-900/40 rounded-lg p-3 border border-white/5">
              <div className="text-[10px] uppercase tracking-wide mb-1 text-slate-500">Endereço</div>
              {row.cliente_endereco}
            </div>
          )}

          {/* WhatsApp */}
          <div className="rounded-xl border border-white/10 bg-slate-900/40 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-sm font-medium text-slate-200 flex items-center gap-2">
                <MessageCircle className="h-4 w-4 text-emerald-400" /> Mensagem WhatsApp (persona Elis)
              </Label>
              <span className="text-xs text-slate-500">{text.length}/4000</span>
            </div>
            <Textarea
              rows={6}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="bg-slate-950/60 border-white/10 text-sm"
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setText(defaultMessage(row))}>
                Restaurar template
              </Button>
              <Button
                size="sm"
                onClick={handleSend}
                disabled={sending || !row.cliente_telefone}
                className="bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/30 gap-1"
              >
                <Send className="h-4 w-4" /> {sending ? "Enviando…" : "Enviar agora"}
              </Button>
            </div>
            {!row.cliente_telefone && (
              <div className="flex items-center justify-between gap-2 rounded-md bg-amber-500/10 border border-amber-500/30 px-3 py-2">
                <span className="text-xs text-amber-300">Telefone não sincronizado nesta base.</span>
                <EnrichPhoneButton renovacaoId={row.id} />
              </div>
            )}
          </div>

          {/* Operação interna */}
          <div className="rounded-xl border border-white/10 bg-slate-900/40 p-4 space-y-3">
            <Label className="text-sm font-medium text-slate-200">Status da negociação</Label>
            <Select value={statusEdit} onValueChange={(v) => setStatusEdit(v as RenovacaoStatusNegociacao)}>
              <SelectTrigger className="bg-slate-950/60 border-white/10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(STATUS_META) as RenovacaoStatusNegociacao[]).map((s) => (
                  <SelectItem key={s} value={s}>{STATUS_META[s].label}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Label className="text-sm font-medium text-slate-200 pt-2">Observações</Label>
            <Textarea
              rows={3}
              value={obs}
              onChange={(e) => setObs(e.target.value)}
              placeholder="Anotações da negociação…"
              className="bg-slate-950/60 border-white/10 text-sm"
            />

            <div className="flex justify-end">
              <Button size="sm" onClick={handleSave} disabled={update.isPending}>
                {update.isPending ? "Salvando…" : "Salvar alterações"}
              </Button>
            </div>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function InfoCell({ icon: Icon, label, value, valueClass }: { icon: any; label: string; value: string; valueClass?: string }) {
  return (
    <div className="rounded-lg border border-white/5 bg-slate-900/40 p-3">
      <div className="text-[10px] uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
        <Icon className="h-3 w-3" /> {label}
      </div>
      <div className={`text-sm mt-1 ${valueClass ?? "text-slate-100"}`}>{value}</div>
    </div>
  );
}

function EnrichPhoneButton({ renovacaoId }: { renovacaoId: string }) {
  const [loading, setLoading] = useState(false);
  const update = useUpdateRenovacao();

  async function handle() {
    setLoading(true);
    try {
      const res = await enrichRenovacaoPhone(renovacaoId);
      if (res?.phone) {
        toast.success("Telefone localizado no IXC");
        // força re-fetch sem fechar drawer: invalida queries via mutate noop
        update.mutate({ id: renovacaoId });
      } else {
        toast.warning("Telefone não encontrado no IXC");
      }
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao buscar telefone");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Button size="sm" variant="outline" onClick={handle} disabled={loading} className="gap-1 h-7 text-xs border-amber-500/40">
      <PhoneCall className="h-3 w-3" />
      {loading ? "Buscando…" : "Buscar no IXC"}
    </Button>
  );
}

export default AdminRenovacaoContratos;

