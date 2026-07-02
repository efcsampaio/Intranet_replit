import { useState, useEffect } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { Send, CheckCircle2, AlertTriangle, CalendarClock, Loader2, Sparkles, RefreshCw, Trophy, CalendarDays } from "lucide-react";
import {
  useRenovacaoOutreachKpis,
  useRenovacaoFailedOutreach,
  useRenovacaoIxcCount,
  enrichRenovacaoPhone,
  triggerRenovacaoCheckRenewals,
} from "@/hooks/useRenovacaoContratos";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import AgendaConversaModal from "@/components/agenda/ConversaModal";
import { RenovacaoHourlyTrend } from "@/components/crm/RenovacaoHourlyTrend";


const CATEGORY_LABEL: Record<string, { label: string; color: string }> = {
  phone_missing: { label: "Sem telefone", color: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
  phone_invalid: { label: "Telefone inválido", color: "bg-orange-500/15 text-orange-300 border-orange-500/30" },
  blocked: { label: "Bloqueado (blacklist)", color: "bg-red-500/15 text-red-300 border-red-500/30" },
  optout: { label: "Opt-out", color: "bg-purple-500/15 text-purple-300 border-purple-500/30" },
  meta_error: { label: "Erro Meta", color: "bg-rose-500/15 text-rose-300 border-rose-500/30" },
  other: { label: "Outro", color: "bg-slate-500/15 text-slate-300 border-slate-500/30" },
  unreachable: { label: "Inalcançável (>7d)", color: "bg-amber-500/15 text-amber-300 border-amber-500/30" },
};

const STATUS_LABEL: Record<string, string> = {
  sent: "Enviada",
  delivered: "Entregue",
  read: "Lida",
  replied: "Respondida",
  failed: "Falhou",
};

// WhatsApp-style ticks: 1 cinza = enviado, 2 cinza = entregue, 2 azul = lida
function WhatsAppTicks({ state }: { state: "sent" | "delivered" | "read" | "failed" }) {
  if (state === "failed") {
    return (
      <svg width="18" height="14" viewBox="0 0 18 14" className="text-red-400" fill="none" aria-label="Falhou">
        <path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  const color = state === "read" ? "text-sky-400" : "text-slate-400";
  const showSecond = state === "delivered" || state === "read";
  return (
    <svg width="22" height="14" viewBox="0 0 22 14" className={color} fill="none" aria-label={state}>
      <path d="M1 7.5l3.2 3.2L10.5 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      {showSecond && (
        <path d="M6.5 10.7L7.7 11.9 16.5 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

function statusToTickState(status: string | null, sentAtIso: string | null): {
  tick: "sent" | "delivered" | "read" | "failed";
  label: string;
  stale: boolean;
} {
  const s = (status ?? "").toLowerCase();
  if (s === "failed") return { tick: "failed", label: "Falhou", stale: false };
  if (s === "replied") return { tick: "read", label: "Respondida", stale: false };
  if (s === "read") return { tick: "read", label: "Lida", stale: false };
  if (s === "delivered") {
    let stale = false;
    if (sentAtIso) {
      const ageDays = (Date.now() - new Date(sentAtIso).getTime()) / 86400000;
      stale = ageDays > 7;
    }
    return { tick: "delivered", label: stale ? "Entregue · inalcançável (>7d)" : "Entregue", stale };
  }
  return { tick: "sent", label: "Enviada", stale: false };
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
  } catch { return iso; }
}

function formatPhone(p?: string | null): string {
  if (!p) return "—";
  const d = p.replace(/\D/g, "");
  if (d.length === 13) return `+${d.slice(0,2)} (${d.slice(2,4)}) ${d.slice(4,9)}-${d.slice(9)}`;
  if (d.length === 11) return `(${d.slice(0,2)}) ${d.slice(2,7)}-${d.slice(7)}`;
  return p;
}

type DetailKind = "disparos" | "sucesso" | "reagendados" | "renovados";

export function RenovacaoOutreachKpis() {
  const { data: kpis, isLoading } = useRenovacaoOutreachKpis();
  const { data: ixcCount, isLoading: loadingIxc } = useRenovacaoIxcCount();
  const [showFailures, setShowFailures] = useState(false);
  const [detail, setDetail] = useState<DetailKind | null>(null);
  const [checking, setChecking] = useState(false);
  const qc = useQueryClient();

  const total = kpis?.total ?? 0;
  const sucesso = kpis?.sucesso ?? 0;
  const falha = kpis?.falha ?? 0;
  const reagendados = kpis?.reagendados_60d ?? 0;
  const renovados = kpis?.renovados ?? 0;
  const renov100 = kpis?.renovados_100_ia ?? 0;
  const renovHumano = kpis?.renovados_com_humano ?? 0;
  const successRate = total > 0 ? Math.round((sucesso / total) * 100) : 0;
  const renovRate = sucesso > 0 ? Math.round((renovados / sucesso) * 100) : 0;

  async function handleCheck() {
    setChecking(true);
    try {
      const r = await triggerRenovacaoCheckRenewals(500);
      toast.success(`Verificação concluída: ${r.renovados} renovados detectados (${r.checked} contratos analisados)`);
      qc.invalidateQueries({ queryKey: ["renovacao_outreach_kpis"] });
      qc.invalidateQueries({ queryKey: ["renovacao_list"] });
      qc.invalidateQueries({ queryKey: ["renovacao_kpis"] });
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao verificar renovações");
    } finally {
      setChecking(false);
    }
  }

  return (
    <>
      <div className="flex items-center justify-end mb-2">
        <Button
          variant="outline"
          size="sm"
          onClick={handleCheck}
          disabled={checking}
          className="text-xs gap-2 border-fuchsia-500/30 text-fuchsia-300 hover:bg-fuchsia-500/10"
        >
          {checking ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
          Verificar renovados no IXC
        </Button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
        <KpiBox
          icon={Trophy}
          label="Renovados hoje (IXC)"
          value={ixcCount?.hoje ?? 0}
          sub={ixcCount ? `Fonte oficial · ${ixcCount.hoje_ref}` : "Consultando IXC…"}
          colorClass="from-emerald-500/25 to-emerald-700/5 border-emerald-500/40 text-emerald-200"
          loading={loadingIxc}
        />
        <KpiBox
          icon={CalendarDays}
          label="Renovados no mês (IXC)"
          value={ixcCount?.mes ?? 0}
          sub={ixcCount ? `Janela ${ixcCount.mes_ref}` : "Consultando IXC…"}
          colorClass="from-teal-500/25 to-teal-700/5 border-teal-500/40 text-teal-200"
          loading={loadingIxc}
        />
        <Card className="p-4 bg-slate-900/40 border-white/10 col-span-2 flex flex-col justify-center">
          <div className="text-[11px] uppercase tracking-wide text-slate-400 mb-1">Filtro espelhado do IXC</div>
          <div className="text-xs text-slate-300 leading-relaxed">
            Data renovação no período · Status contrato <span className="text-emerald-300">Ativo, Inativo, Negativado</span> · Status acesso <span className="text-emerald-300">A, CM, CA, FA</span> (exclui <span className="text-amber-300">Aguardando Assinatura</span>).
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
        <KpiBox
          icon={Send}
          label="Disparos"
          value={total}
          sub="Campanha Cecilia"
          colorClass="from-cyan-500/20 to-cyan-700/5 border-cyan-500/30 text-cyan-300"
          loading={isLoading}
          onClick={total > 0 ? () => setDetail("disparos") : undefined}
        />
        <KpiBox
          icon={CheckCircle2}
          label="Sucesso"
          value={sucesso}
          sub={total > 0 ? `${successRate}% entregues` : "—"}
          colorClass="from-emerald-500/20 to-emerald-700/5 border-emerald-500/30 text-emerald-300"
          loading={isLoading}
          onClick={sucesso > 0 ? () => setDetail("sucesso") : undefined}
        />
        <KpiBox
          icon={Sparkles}
          label="Renovados · 100% IA"
          value={renov100}
          sub={renovados > 0 ? `${Math.round((renov100 / renovados) * 100)}% do total` : "Sem intervenção humana"}
          colorClass="from-fuchsia-500/20 to-fuchsia-700/5 border-fuchsia-500/30 text-fuchsia-300"
          loading={isLoading}
          onClick={renovados > 0 ? () => setDetail("renovados") : undefined}
        />
        <KpiBox
          icon={Sparkles}
          label="Renovados · c/ humano"
          value={renovHumano}
          sub={renovados > 0 ? `${Math.round((renovHumano / renovados) * 100)}% do total · ${renovados} no piloto` : "IA + operador"}
          colorClass="from-violet-500/20 to-violet-700/5 border-violet-500/30 text-violet-300"
          loading={isLoading}
          onClick={renovados > 0 ? () => setDetail("renovados") : undefined}
        />
        <KpiBox
          icon={AlertTriangle}
          label="Falha"
          value={falha}
          sub={falha > 0 ? "Enriquecer →" : "Nenhuma"}
          colorClass="from-red-500/20 to-red-700/5 border-red-500/30 text-red-300"
          loading={isLoading}
          onClick={falha > 0 ? () => setShowFailures(true) : undefined}
        />
        <KpiBox
          icon={CalendarClock}
          label="Reagendados"
          value={reagendados}
          sub="+60 dias"
          colorClass="from-amber-500/20 to-amber-700/5 border-amber-500/30 text-amber-300"
          loading={isLoading}
          onClick={reagendados > 0 ? () => setDetail("reagendados") : undefined}
        />
      </div>

      <div className="mt-2 text-xs text-slate-400 text-right">
        Total renovado no piloto: <span className="text-fuchsia-300 font-semibold">{renovados}</span>
        {" "}({renov100} 100% IA + {renovHumano} c/ humano{renov100 + renovHumano !== renovados ? ` · ${renovados - renov100 - renovHumano} sem match de conversa` : ""})
      </div>


      <div className="mt-3">
        <RenovacaoHourlyTrend />
      </div>

      <RenovacaoFailuresModal open={showFailures} onClose={() => setShowFailures(false)} />
      <RenovacaoDetailModal kind={detail} onClose={() => setDetail(null)} />
    </>
  );
}

function KpiBox({
  icon: Icon, label, value, sub, colorClass, loading, onClick,
}: {
  icon: any; label: string; value: number; sub: string;
  colorClass: string; loading?: boolean; onClick?: () => void;
}) {
  return (
    <Card
      className={`p-4 bg-gradient-to-br ${colorClass} ${onClick ? "cursor-pointer hover:brightness-110 transition" : ""}`}
      onClick={onClick}
    >
      <div className="flex items-center justify-between">
        <Icon className="h-5 w-5 opacity-80" />
        <span className="text-xs uppercase tracking-wide opacity-70">{label}</span>
      </div>
      <div className="mt-2 text-3xl font-bold tabular-nums">
        {loading ? "…" : value.toLocaleString("pt-BR")}
      </div>
      <div className="text-xs opacity-80 mt-1">{sub}</div>
    </Card>
  );
}

interface DetailRow {
  id: string;
  cliente_nome: string | null;
  phone: string | null;
  status: string | null;
  sent_at: string | null;
  proxima_tentativa_at?: string | null;
  button_clicked?: string | null;
}

function RenovacaoDetailModal({ kind, onClose }: { kind: DetailKind | null; onClose: () => void }) {
  const [rows, setRows] = useState<DetailRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [openPhone, setOpenPhone] = useState<{ phone: string; name?: string } | null>(null);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;
  useEffect(() => { setPage(1); }, [kind]);

  useEffect(() => {
    if (!kind) { setRows([]); return; }
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        if (kind === "reagendados") {
          const { data, error } = await supabase
            .from("contratos_renovacao")
            .select("id, cliente_nome, cliente_telefone, status_negociacao, proxima_tentativa_at, ultimo_contato_at")
            .not("proxima_tentativa_at", "is", null)
            .order("proxima_tentativa_at", { ascending: true })
            .limit(300);
          if (error) throw error;
          if (cancelled) return;
          setRows((data ?? []).map((r: any) => ({
            id: r.id,
            cliente_nome: r.cliente_nome,
            phone: r.cliente_telefone,
            status: r.status_negociacao,
            sent_at: r.ultimo_contato_at,
            proxima_tentativa_at: r.proxima_tentativa_at,
          })));
        } else if (kind === "renovados") {
          // Contratos com status_negociacao='renovado' que receberam disparo
          const [outreachRes, contratosRes] = await Promise.all([
            supabase
              .from("renovacao_outreach")
              .select("renovacao_id, sent_at")
              .not("renovacao_id", "is", null)
              .order("sent_at", { ascending: true })
              .limit(20000),
            supabase
              .from("contratos_renovacao")
              .select("id, cliente_nome, cliente_telefone, status_negociacao, data_renovacao_ixc, data_renovacao_efetiva")
              .eq("status_negociacao", "renovado")
              .order("data_renovacao_efetiva", { ascending: false, nullsFirst: false })
              .limit(20000),
          ]);
          if (outreachRes.error) throw outreachRes.error;
          if (contratosRes.error) throw contratosRes.error;
          const firstSent = new Map<string, string>();
          for (const r of (outreachRes.data ?? []) as Array<{ renovacao_id: string; sent_at: string }>) {
            const prev = firstSent.get(r.renovacao_id);
            if (!prev || r.sent_at < prev) firstSent.set(r.renovacao_id, r.sent_at);
          }
          const filtered = ((contratosRes.data ?? []) as Array<any>)
            .map((c) => ({ c, sent: firstSent.get(c.id) }))
            .filter(({ sent }) => !!sent)
            .slice(0, 300);
          if (cancelled) return;
          setRows(filtered.map(({ c, sent }) => ({
            id: c.id,
            cliente_nome: c.cliente_nome,
            phone: c.cliente_telefone,
            status: c.status_negociacao,
            sent_at: sent ?? null,
            proxima_tentativa_at: c.data_renovacao_ixc ?? c.data_renovacao_efetiva,
          })));

        } else {
          let q = supabase
            .from("renovacao_outreach")
            .select("id, phone, status, sent_at, button_clicked, contratos_renovacao(cliente_nome)")
            .order("sent_at", { ascending: false })
            .limit(300);
          if (kind === "sucesso") q = q.in("status", ["sent", "delivered", "read", "replied"]);
          // 'disparos' = todos
          const { data, error } = await q;
          if (error) throw error;
          if (cancelled) return;
          const staleCutoffMs = Date.now() - 7 * 86400_000;
          let mapped = (data ?? []).map((r: any) => ({
            id: r.id,
            cliente_nome: r.contratos_renovacao?.cliente_nome ?? null,
            phone: r.phone,
            status: r.status,
            sent_at: r.sent_at,
            button_clicked: r.button_clicked,
          }));
          // Sucesso não inclui entregues há >7d (reclassificadas como falha)
          if (kind === "sucesso") {
            mapped = mapped.filter((r) => {
              if (r.status !== "delivered") return true;
              return !r.sent_at || new Date(r.sent_at).getTime() >= staleCutoffMs;
            });
          }
          setRows(mapped);
        }
      } catch (e: any) {
        toast.error(e?.message ?? "Falha ao carregar");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [kind]);

  const titleMap: Record<DetailKind, { title: string; desc: string; icon: any; color: string }> = {
    disparos: { title: "Disparos da campanha", desc: "Todos os contratos disparados pela Cecilia.", icon: Send, color: "text-cyan-400" },
    sucesso: { title: "Disparos com sucesso", desc: "Mensagens entregues, lidas ou respondidas.", icon: CheckCircle2, color: "text-emerald-400" },
    reagendados: { title: "Reagendados (+60 dias)", desc: "Contratos com próxima tentativa programada.", icon: CalendarClock, color: "text-amber-400" },
    renovados: { title: "Renovados após disparo", desc: "Clientes que receberam disparo e tiveram a renovação efetivada no IXC depois disso.", icon: Sparkles, color: "text-fuchsia-400" },
  };
  const meta = kind ? titleMap[kind] : null;
  const Icon = meta?.icon;

  return (
    <>
      <Dialog open={!!kind} onOpenChange={(o) => { if (!o) onClose(); }}>
        <DialogContent className="bg-slate-950 border-white/10 text-slate-100 max-w-4xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-100">
              {Icon && <Icon className={`h-5 w-5 ${meta!.color}`} />}
              {meta?.title}
            </DialogTitle>
            <DialogDescription className="text-slate-400">
              {meta?.desc} Clique em uma linha para ver a conversa.
            </DialogDescription>
          </DialogHeader>

          {loading && (
            <div className="py-8 text-center text-slate-500 flex items-center justify-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
            </div>
          )}

          {!loading && rows.length === 0 && (
            <div className="py-8 text-center text-slate-500">Nenhum registro.</div>
          )}

          {!loading && rows.length > 0 && (() => {
            const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
            const currentPage = Math.min(page, totalPages);
            const paged = rows.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
            return (
              <>
                <Table>
                  <TableHeader>
                    <TableRow className="border-white/10 hover:bg-transparent">
                      <TableHead className="text-slate-400">Cliente</TableHead>
                      <TableHead className="text-slate-400">Telefone</TableHead>
                      <TableHead className="text-slate-400">Status</TableHead>
                      {kind === "reagendados"
                        ? <TableHead className="text-slate-400">Próxima tentativa</TableHead>
                        : kind === "renovados"
                          ? <TableHead className="text-slate-400">Renovado em</TableHead>
                          : <TableHead className="text-slate-400">Enviado em</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {paged.map((r) => (
                      <TableRow
                        key={r.id}
                        className="border-white/5 hover:bg-white/5 cursor-pointer"
                        onClick={() => r.phone && setOpenPhone({ phone: r.phone, name: r.cliente_nome ?? undefined })}
                      >
                        <TableCell className="text-slate-200 text-sm">{r.cliente_nome ?? "—"}</TableCell>
                        <TableCell className="text-slate-300 text-xs font-mono">{formatPhone(r.phone)}</TableCell>
                        <TableCell className="text-xs">
                          {(kind === "disparos" || kind === "sucesso") ? (() => {
                            const t = statusToTickState(r.status, r.sent_at);
                            return (
                              <div className="flex items-center gap-2" title={t.label}>
                                <WhatsAppTicks state={t.tick} />
                                <span className={t.stale ? "text-amber-300" : "text-slate-300"}>
                                  {t.label}
                                </span>
                                {r.button_clicked && (
                                  <span className="text-emerald-300">· {r.button_clicked}</span>
                                )}
                              </div>
                            );
                          })() : (
                            <Badge variant="outline" className="text-slate-300 border-slate-600">
                              {STATUS_LABEL[r.status ?? ""] ?? r.status ?? "—"}
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-slate-500 text-xs tabular-nums">
                          {kind === "renovados"
                            ? (r.proxima_tentativa_at ? new Date(r.proxima_tentativa_at + "T00:00:00").toLocaleDateString("pt-BR") : "—")
                            : formatDateTime(kind === "reagendados" ? r.proxima_tentativa_at ?? null : r.sent_at)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                {rows.length > PAGE_SIZE && (
                  <div className="flex items-center justify-between text-[11px] text-slate-400 pt-3">
                    <span>
                      {(currentPage - 1) * PAGE_SIZE + 1}–
                      {Math.min(currentPage * PAGE_SIZE, rows.length)} de {rows.length}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPage((p) => Math.max(1, p - 1))}
                        disabled={currentPage === 1}
                        className="px-2 py-1 rounded border border-white/10 hover:bg-white/5 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        ← Anterior
                      </button>
                      <span className="tabular-nums">{currentPage} / {totalPages}</span>
                      <button
                        type="button"
                        onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                        disabled={currentPage === totalPages}
                        className="px-2 py-1 rounded border border-white/10 hover:bg-white/5 disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        Próxima →
                      </button>
                    </div>
                  </div>
                )}
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      <AgendaConversaModal
        open={!!openPhone}
        onOpenChange={(v) => !v && setOpenPhone(null)}
        phone={openPhone?.phone ?? null}
        clientName={openPhone?.name}
      />
    </>
  );
}

function RenovacaoFailuresModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data: failures, isLoading, refetch } = useRenovacaoFailedOutreach(open);
  const [enrichingId, setEnrichingId] = useState<string | null>(null);

  async function handleEnrich(renovacaoId: string | null) {
    if (!renovacaoId) { toast.error("Sem renovação vinculada"); return; }
    setEnrichingId(renovacaoId);
    try {
      const r = await enrichRenovacaoPhone(renovacaoId);
      if (r.ok && r.phone) toast.success(`Telefone enriquecido: ${r.phone}`);
      else toast.warning(r.found_in_ixc ? "Telefone não encontrado no IXC" : "Sem dados para enriquecer");
      refetch();
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao enriquecer");
    } finally {
      setEnrichingId(null);
    }
  }

  const grouped = (failures ?? []).reduce<Record<string, typeof failures>>((acc, f) => {
    const cat = f.failure_category ?? "other";
    (acc[cat] ||= [] as any).push(f);
    return acc;
  }, {});

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="bg-slate-950 border-white/10 text-slate-100 max-w-4xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-slate-100">
            <AlertTriangle className="h-5 w-5 text-red-400" />
            Falhas de disparo · Enriquecer dados
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            Contratos cujo disparo falhou. Agrupados pela causa para facilitar o enriquecimento.
          </DialogDescription>
        </DialogHeader>

        {isLoading && <div className="py-8 text-center text-slate-500">Carregando…</div>}

        {!isLoading && Object.keys(grouped).length === 0 && (
          <div className="py-8 text-center text-slate-500">Nenhuma falha registrada 🎉</div>
        )}

        {Object.entries(grouped).map(([cat, items]) => {
          const meta = CATEGORY_LABEL[cat] ?? CATEGORY_LABEL.other;
          return (
            <div key={cat} className="mt-4">
              <div className="flex items-center gap-2 mb-2">
                <Badge variant="outline" className={meta.color}>{meta.label}</Badge>
                <span className="text-xs text-slate-500">{items?.length ?? 0} contrato(s)</span>
              </div>
              <Table>
                <TableHeader>
                  <TableRow className="border-white/10 hover:bg-transparent">
                    <TableHead className="text-slate-400">Cliente</TableHead>
                    <TableHead className="text-slate-400">Telefone</TableHead>
                    <TableHead className="text-slate-400">Motivo</TableHead>
                    <TableHead className="text-slate-400">Disparo</TableHead>
                    <TableHead className="text-slate-400 text-right">Ação</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(items ?? []).map((f) => (
                    <TableRow key={f.id} className="border-white/5 hover:bg-white/5">
                      <TableCell className="text-slate-200 text-sm">{f.cliente_nome ?? "—"}</TableCell>
                      <TableCell className="text-slate-300 text-xs">{formatPhone(f.phone)}</TableCell>
                      <TableCell className="text-slate-400 text-xs truncate max-w-[260px]">{f.failure_reason ?? "—"}</TableCell>
                      <TableCell className="text-slate-500 text-xs tabular-nums">{formatDateTime(f.sent_at)}</TableCell>
                      <TableCell className="text-right">
                        {(cat === "phone_missing" || cat === "phone_invalid") && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={enrichingId === f.renovacao_id}
                            onClick={() => handleEnrich(f.renovacao_id)}
                            className="gap-1 h-7 text-xs"
                          >
                            {enrichingId === f.renovacao_id
                              ? <><Loader2 className="h-3 w-3 animate-spin" /> Enriquecendo</>
                              : "Enriquecer"}
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          );
        })}
      </DialogContent>
    </Dialog>
  );
}
