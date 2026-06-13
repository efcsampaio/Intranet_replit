// src/components/crm/AdminRemarketing.tsx — Painel de acionamentos & sugestões de remarketing
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  RefreshCw, Loader2, CheckCircle2, XCircle, Clock, MessageSquare,
  TrendingUp, AlertTriangle, Sparkles, Phone, Calendar, Eye, ShieldOff,
} from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { toast } from "@/components/ui/use-toast";
import { REASON_CATEGORIES } from "./AdminBlacklist";

type Row = {
  id: string;
  ixc_client_id: string;
  phone: string;
  client_name: string | null;
  conversation_id: string | null;
  outreach_type: string;
  triggered_at: string;
  ended_at: string | null;
  summary: string | null;
  client_response_summary: string | null;
  message_count: number;
  engagement_level: string | null;
  sentiment_with_k2: string | null;
  return_probability: number | null;
  return_window: string | null;
  detected_churn_reason: string | null;
  main_objections: string[] | null;
  current_provider: string | null;
  provider_disclosed: boolean;
  signals: Record<string, boolean> | null;
  next_contact_suggested_at: string | null;
  next_contact_reason: string | null;
  next_contact_status: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
  ai_model: string | null;
};

const ENGAGEMENT_COLOR: Record<string, string> = {
  frio: "bg-slate-700 text-slate-200",
  morno: "bg-amber-500/20 text-amber-300 border-amber-500/30",
  quente: "bg-orange-500/20 text-orange-300 border-orange-500/30",
  muito_quente: "bg-red-500/20 text-red-300 border-red-500/30",
};

const SENTIMENT_COLOR: Record<string, string> = {
  revoltado: "bg-red-500/20 text-red-300 border-red-500/30",
  chateado: "bg-orange-500/20 text-orange-300 border-orange-500/30",
  neutro: "bg-slate-600/40 text-slate-200",
  receptivo: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
  saudoso: "bg-k2-cyan/20 text-k2-cyan border-k2-cyan/30",
};

const STATUS_COLOR: Record<string, string> = {
  pending_review: "bg-amber-500/20 text-amber-300 border-amber-500/30",
  approved: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
  rejected: "bg-slate-700 text-slate-300",
  executed: "bg-k2-cyan/20 text-k2-cyan border-k2-cyan/30",
  none: "bg-slate-700 text-slate-400",
};

const STATUS_LABEL: Record<string, string> = {
  pending_review: "Pendente",
  approved: "Aprovado",
  rejected: "Rejeitado",
  executed: "Executado",
  none: "Sem retorno",
};

function fmtDate(s: string | null) {
  if (!s) return "—";
  try { return format(new Date(s), "dd/MM/yy HH:mm", { locale: ptBR }); } catch { return s; }
}

function fmtWindow(w: string | null) {
  if (!w) return "—";
  return ({ agora: "agora", "30d": "30 dias", "90d": "90 dias", "6m_plus": "6m+", nunca: "nunca" } as any)[w] ?? w;
}

export function AdminRemarketing() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<"pending" | "all">("pending");
  const [detail, setDetail] = useState<Row | null>(null);
  const [reviewNotes, setReviewNotes] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [blacklisting, setBlacklisting] = useState(false);
  const [blCategory, setBlCategory] = useState("falecimento");

  async function load() {
    setLoading(true);
    const { data, error } = await supabase
      .from("client_outreach_log" as any)
      .select("*")
      .order("triggered_at", { ascending: false })
      .limit(200);
    if (error) {
      toast({ title: "Erro ao carregar", description: error.message, variant: "destructive" });
    } else {
      setRows((data as any) ?? []);
    }
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  const pending = useMemo(() => rows.filter((r) => r.next_contact_status === "pending_review"), [rows]);

  const visible = tab === "pending" ? pending : rows;

  async function review(id: string, status: "approved" | "rejected", notes?: string) {
    setBusyId(id);
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase
      .from("client_outreach_log" as any)
      .update({
        next_contact_status: status,
        reviewed_by: user?.id ?? null,
        reviewed_at: new Date().toISOString(),
        review_notes: notes ?? null,
      })
      .eq("id", id);
    setBusyId(null);
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: status === "approved" ? "Aprovado" : "Rejeitado", description: status === "approved" ? "Agendado para reacionamento futuro." : "Cliente removido da fila." });
    setDetail(null);
    setReviewNotes("");
    load();
  }

  async function addToBlacklist(row: Row, category: string) {
    const reason = window.prompt(
      `Motivo para adicionar ${row.client_name || "este contato"} à blacklist (não receberá mais nenhuma campanha):`,
      category === "falecimento" ? "Falecimento na família — não contatar" : "",
    );
    if (reason === null) return;
    if (!reason.trim()) {
      toast({ title: "Motivo obrigatório", variant: "destructive" });
      return;
    }
    setBlacklisting(true);
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase.from("crm_blacklist").insert({
      phone: row.phone || null,
      ixc_client_id: row.ixc_client_id || null,
      client_name: row.client_name || null,
      reason: reason.trim(),
      reason_category: category,
      created_by: user?.id ?? null,
    });
    setBlacklisting(false);
    if (error) {
      toast({ title: "Erro ao adicionar", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Adicionado à blacklist", description: "Este contato não entrará em nenhuma campanha." });
    setDetail(null);
  }

  return (
    <div className="space-y-4">
      <Card className="bg-slate-900/60 border-white/10 p-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-100 flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-k2-cyan" />
              Remarketing & Acionamentos
            </h2>
            <p className="text-sm text-slate-400 mt-1">
              Cada conversa de win-back gera um relatório automático com classificação da IA. Revise e aprove os reacionamentos sugeridos.
            </p>
          </div>
          <Button onClick={load} disabled={loading} variant="outline" className="border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            <span className="ml-2">Atualizar</span>
          </Button>
        </div>
      </Card>

      <Tabs value={tab} onValueChange={(v) => setTab(v as any)}>
        <TabsList className="bg-slate-900/60 border border-white/10">
          <TabsTrigger value="pending">
            Pendentes <Badge className="ml-2 bg-amber-500/20 text-amber-300 border-amber-500/30">{pending.length}</Badge>
          </TabsTrigger>
          <TabsTrigger value="all">Todos ({rows.length})</TabsTrigger>
        </TabsList>

        <TabsContent value={tab} className="mt-4 space-y-3">
          {visible.length === 0 && !loading && (
            <Card className="bg-slate-900/40 border-white/10 p-8 text-center text-slate-400">
              {tab === "pending" ? "Nenhum acionamento pendente de revisão." : "Nenhum acionamento registrado ainda."}
            </Card>
          )}

          {visible.map((r) => (
            <Card key={r.id} className="bg-slate-900/60 border-white/10 p-4 hover:border-k2-cyan/30 transition-colors">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="flex-1 min-w-[240px]">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-slate-100">{r.client_name ?? "—"}</span>
                    <span className="text-xs text-slate-400 flex items-center gap-1"><Phone className="h-3 w-3" />{r.phone}</span>
                    <Badge className={STATUS_COLOR[r.next_contact_status] ?? ""}>{STATUS_LABEL[r.next_contact_status] ?? r.next_contact_status}</Badge>
                  </div>
                  <div className="flex items-center gap-2 mt-2 flex-wrap text-xs">
                    {r.engagement_level && (
                      <Badge variant="outline" className={ENGAGEMENT_COLOR[r.engagement_level] ?? ""}>
                        Engajamento: {r.engagement_level.replace("_", " ")}
                      </Badge>
                    )}
                    {r.sentiment_with_k2 && (
                      <Badge variant="outline" className={SENTIMENT_COLOR[r.sentiment_with_k2] ?? ""}>
                        Sentimento: {r.sentiment_with_k2}
                      </Badge>
                    )}
                    {typeof r.return_probability === "number" && (
                      <Badge variant="outline" className="border-white/10 text-slate-200 flex items-center gap-1">
                        <TrendingUp className="h-3 w-3" /> {r.return_probability}% volta
                      </Badge>
                    )}
                    <Badge variant="outline" className="border-white/10 text-slate-300 flex items-center gap-1">
                      <Calendar className="h-3 w-3" /> Janela: {fmtWindow(r.return_window)}
                    </Badge>
                    {r.current_provider && (
                      <Badge variant="outline" className="border-white/10 text-slate-300">
                        Provedor atual: {r.current_provider}
                      </Badge>
                    )}
                    {r.provider_disclosed === false && r.current_provider == null && (
                      <Badge variant="outline" className="border-white/10 text-slate-500">Provedor: não informado</Badge>
                    )}
                  </div>
                  {r.summary && <p className="text-sm text-slate-300 mt-3 line-clamp-2">{r.summary}</p>}
                  {r.next_contact_suggested_at && (
                    <p className="text-xs text-k2-cyan mt-2 flex items-center gap-1">
                      <Clock className="h-3 w-3" /> Próximo contato sugerido: {fmtDate(r.next_contact_suggested_at)}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-2 items-end">
                  <Button size="sm" variant="outline" className="border-white/10" onClick={() => { setDetail(r); setReviewNotes(r.review_notes ?? ""); }}>
                    <Eye className="h-4 w-4 mr-1" /> Detalhes
                  </Button>
                  {r.next_contact_status === "pending_review" && (
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" className="border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10"
                        disabled={busyId === r.id}
                        onClick={() => review(r.id, "approved")}>
                        <CheckCircle2 className="h-4 w-4 mr-1" /> Aprovar
                      </Button>
                      <Button size="sm" variant="outline" className="border-red-500/30 text-red-300 hover:bg-red-500/10"
                        disabled={busyId === r.id}
                        onClick={() => review(r.id, "rejected")}>
                        <XCircle className="h-4 w-4 mr-1" /> Rejeitar
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </TabsContent>
      </Tabs>

      <Dialog open={!!detail} onOpenChange={(o) => { if (!o) { setDetail(null); setReviewNotes(""); } }}>
        <DialogContent className="max-w-2xl bg-slate-900 border-white/10 text-slate-100 max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageSquare className="h-5 w-5 text-k2-cyan" />
              {detail?.client_name ?? "Acionamento"}
            </DialogTitle>
          </DialogHeader>

          {detail && (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div><span className="text-slate-400">Telefone:</span> {detail.phone}</div>
                <div><span className="text-slate-400">Tipo:</span> {detail.outreach_type}</div>
                <div><span className="text-slate-400">Início:</span> {fmtDate(detail.triggered_at)}</div>
                <div><span className="text-slate-400">Fim:</span> {fmtDate(detail.ended_at)}</div>
                <div><span className="text-slate-400">Mensagens:</span> {detail.message_count}</div>
                <div><span className="text-slate-400">Modelo IA:</span> {detail.ai_model ?? "—"}</div>
              </div>

              <div className="bg-slate-800/40 rounded p-3">
                <div className="text-xs text-slate-400 mb-1">Resumo da conversa</div>
                <p className="text-slate-100">{detail.summary ?? "—"}</p>
              </div>

              <div className="bg-slate-800/40 rounded p-3">
                <div className="text-xs text-slate-400 mb-1">Como o cliente respondeu</div>
                <p className="text-slate-100">{detail.client_response_summary ?? "—"}</p>
              </div>

              <div className="bg-slate-800/40 rounded p-3">
                <div className="text-xs text-slate-400 mb-1">Motivo real do churn (detectado pela IA)</div>
                <p className="text-slate-100">{detail.detected_churn_reason ?? "—"}</p>
              </div>

              {detail.main_objections && detail.main_objections.length > 0 && (
                <div className="bg-slate-800/40 rounded p-3">
                  <div className="text-xs text-slate-400 mb-2">Principais objeções</div>
                  <div className="flex flex-wrap gap-1">
                    {detail.main_objections.map((o, i) => (
                      <Badge key={i} variant="outline" className="border-white/10 text-slate-200">{o}</Badge>
                    ))}
                  </div>
                </div>
              )}

              {detail.signals && Object.keys(detail.signals).length > 0 && (
                <div className="bg-slate-800/40 rounded p-3">
                  <div className="text-xs text-slate-400 mb-2 flex items-center gap-1"><AlertTriangle className="h-3 w-3" /> Sinais detectados</div>
                  <div className="flex flex-wrap gap-1">
                    {Object.entries(detail.signals).filter(([_, v]) => v).map(([k]) => (
                      <Badge key={k} variant="outline" className="border-white/10 text-slate-200">{k.replace(/_/g, " ")}</Badge>
                    ))}
                  </div>
                </div>
              )}

              {detail.next_contact_reason && (
                <div className="bg-k2-cyan/5 border border-k2-cyan/20 rounded p-3">
                  <div className="text-xs text-k2-cyan mb-1">Sugestão de re-acionamento</div>
                  <p className="text-slate-100">{detail.next_contact_reason}</p>
                  {detail.next_contact_suggested_at && (
                    <p className="text-xs text-slate-400 mt-2">Quando: {fmtDate(detail.next_contact_suggested_at)}</p>
                  )}
                </div>
              )}

              {detail.next_contact_status === "pending_review" && (
                <div>
                  <label className="text-xs text-slate-400">Notas de revisão (opcional)</label>
                  <Textarea
                    value={reviewNotes}
                    onChange={(e) => setReviewNotes(e.target.value)}
                    className="mt-1 bg-slate-800 border-white/10"
                    rows={2}
                  />
                </div>
              )}
            </div>
          )}

          {detail && (
            <div className="rounded border border-rose-500/20 bg-rose-500/5 p-3 space-y-2">
              <div className="text-xs text-rose-200/90 font-medium flex items-center gap-1.5">
                <ShieldOff className="h-4 w-4" /> Remover de todas as campanhas (blacklist)
              </div>
              <div className="flex items-center gap-2">
                <Select value={blCategory} onValueChange={setBlCategory}>
                  <SelectTrigger className="h-9 bg-slate-800 border-white/10 text-xs flex-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-slate-900 border-white/10 text-slate-100">
                    {REASON_CATEGORIES.map((c) => (
                      <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={blacklisting}
                  onClick={() => detail && addToBlacklist(detail, blCategory)}
                  className="gap-2 border-rose-500/30 text-rose-300 hover:text-rose-200 hover:bg-rose-500/10"
                >
                  {blacklisting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldOff className="h-4 w-4" />}
                  Adicionar à blacklist
                </Button>
              </div>
            </div>
          )}

          <DialogFooter>
            {detail?.next_contact_status === "pending_review" ? (
              <>
                <Button variant="outline" className="border-red-500/30 text-red-300 hover:bg-red-500/10"
                  disabled={busyId === detail.id}
                  onClick={() => detail && review(detail.id, "rejected", reviewNotes)}>
                  <XCircle className="h-4 w-4 mr-1" /> Rejeitar
                </Button>
                <Button className="bg-emerald-500 hover:bg-emerald-600 text-slate-900"
                  disabled={busyId === detail?.id}
                  onClick={() => detail && review(detail.id, "approved", reviewNotes)}>
                  <CheckCircle2 className="h-4 w-4 mr-1" /> Aprovar reacionamento
                </Button>
              </>
            ) : (
              <Button variant="outline" className="border-white/10" onClick={() => setDetail(null)}>Fechar</Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
