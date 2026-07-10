// AdminKommo — painel espelho Kommo dentro do CRM.
// Fase 1: leitura + kanban por status_elis + botão "Sincronizar agora".
import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useKommoOpportunities, useKommoKpis, useKommoLastSync, runKommoPollNow, updateOpportunityStatus, type KommoOpportunityRow } from "@/hooks/useKommo";
import { toast } from "@/hooks/use-toast";
import { RefreshCw, MessageCircle, Instagram, Facebook, Users, Flame, Handshake, Trophy, XCircle, Clock } from "lucide-react";

const STATUS_COLUMNS: Array<{ key: string; label: string; color: string }> = [
  { key: "novo", label: "Novo", color: "bg-slate-500/20 text-slate-200" },
  { key: "aquecendo", label: "Aquecendo", color: "bg-amber-500/20 text-amber-200" },
  { key: "qualificado", label: "Qualificado", color: "bg-cyan-500/20 text-cyan-200" },
  { key: "pronto_para_venda", label: "Pronto p/ venda", color: "bg-emerald-500/20 text-emerald-200" },
  { key: "handoff", label: "Handoff", color: "bg-violet-500/20 text-violet-200" },
  { key: "vendido", label: "Vendido", color: "bg-green-600/20 text-green-200" },
  { key: "reabordar", label: "Reabordar", color: "bg-blue-500/20 text-blue-200" },
  { key: "perdido", label: "Perdido", color: "bg-red-500/20 text-red-200" },
];

function channelIcon(ch: string | null | undefined) {
  if (ch === "whatsapp") return <MessageCircle className="h-3.5 w-3.5 text-emerald-400" />;
  if (ch === "instagram") return <Instagram className="h-3.5 w-3.5 text-pink-400" />;
  if (ch === "facebook") return <Facebook className="h-3.5 w-3.5 text-blue-400" />;
  return <MessageCircle className="h-3.5 w-3.5 text-slate-500" />;
}

function OpportunityCard({ row, onChange }: { row: KommoOpportunityRow; onChange: () => void }) {
  const [busy, setBusy] = useState(false);

  const changeStatus = async (newStatus: string) => {
    setBusy(true);
    try {
      await updateOpportunityStatus(row.id, newStatus);
      toast({ title: "Status atualizado", description: `→ ${newStatus}` });
      onChange();
    } catch (e) {
      toast({ title: "Erro", description: (e as Error).message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const name = row.contact?.name ?? row.lead?.name ?? `Lead #${row.lead_id}`;
  const phone = row.contact?.phone ?? "—";
  const price = row.lead?.price ? `R$ ${Number(row.lead.price).toLocaleString("pt-BR")}` : null;

  return (
    <Card className="p-3 bg-slate-900/60 border-white/10 space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-xs text-slate-400 mb-0.5">
            {channelIcon(row.channel)}
            <span className="truncate">{row.channel ?? "sem canal"}</span>
          </div>
          <div className="text-sm font-medium text-slate-100 truncate">{name}</div>
          <div className="text-xs text-slate-400 font-mono">{phone}</div>
        </div>
        {price && <Badge variant="outline" className="text-emerald-300 border-emerald-500/30 shrink-0">{price}</Badge>}
      </div>
      {row.lead?.tags && row.lead.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {row.lead.tags.slice(0, 3).map((t) => (
            <Badge key={t} variant="secondary" className="text-[10px] px-1.5 py-0">{t}</Badge>
          ))}
        </div>
      )}
      <div className="flex items-center justify-between pt-1">
        <span className="text-[10px] text-slate-500">
          {new Date(row.first_seen_at).toLocaleDateString("pt-BR")}
        </span>
        <Select disabled={busy} value={row.status_elis} onValueChange={changeStatus}>
          <SelectTrigger className="h-7 text-xs w-[130px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_COLUMNS.map((c) => (
              <SelectItem key={c.key} value={c.key} className="text-xs">{c.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </Card>
  );
}

export function AdminKommo() {
  const [channelFilter, setChannelFilter] = useState<string | null>(null);
  const { rows, loading, reload } = useKommoOpportunities(channelFilter);
  const { kpis, reload: reloadKpis } = useKommoKpis();
  const { run, reload: reloadRun } = useKommoLastSync();
  const [syncing, setSyncing] = useState(false);

  const grouped = useMemo(() => {
    const map: Record<string, KommoOpportunityRow[]> = {};
    STATUS_COLUMNS.forEach((c) => (map[c.key] = []));
    rows.forEach((r) => {
      if (!map[r.status_elis]) map[r.status_elis] = [];
      map[r.status_elis].push(r);
    });
    return map;
  }, [rows]);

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

  const kpiCards = [
    { label: "Total ativas", value: kpis.total, icon: Users, color: "text-slate-200" },
    { label: "Novas hoje", value: kpis.novos_hoje, icon: Flame, color: "text-amber-300" },
    { label: "Prontas p/ venda", value: kpis.pronto_para_venda, icon: Trophy, color: "text-emerald-300" },
    { label: "Em handoff", value: kpis.handoff, icon: Handshake, color: "text-violet-300" },
    { label: "Perdidas", value: kpis.perdido, icon: XCircle, color: "text-red-300" },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold text-slate-100">Kommo — Oportunidades</h2>
          <p className="text-sm text-slate-400">
            Espelho dos leads Kommo (WhatsApp, Facebook, Instagram) para a Elis conduzir até o fechamento.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={channelFilter ?? "all"} onValueChange={(v) => setChannelFilter(v === "all" ? null : v)}>
            <SelectTrigger className="w-[160px] h-9"><SelectValue placeholder="Canal" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os canais</SelectItem>
              <SelectItem value="whatsapp">WhatsApp</SelectItem>
              <SelectItem value="facebook">Facebook</SelectItem>
              <SelectItem value="instagram">Instagram</SelectItem>
            </SelectContent>
          </Select>
          <Button onClick={syncNow} disabled={syncing} size="sm" className="gap-2">
            <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
            Sincronizar agora
          </Button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        {kpiCards.map(({ label, value, icon: Icon, color }) => (
          <Card key={label} className="p-4 bg-slate-900/60 border-white/10">
            <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
              <Icon className={`h-4 w-4 ${color}`} />
              {label}
            </div>
            <div className={`text-2xl font-semibold ${color}`}>{value}</div>
          </Card>
        ))}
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

      {/* Kanban */}
      {loading ? (
        <div className="text-center py-12 text-slate-400">Carregando…</div>
      ) : rows.length === 0 ? (
        <Card className="p-12 text-center bg-slate-900/40 border-white/10">
          <Users className="h-12 w-12 mx-auto mb-3 text-slate-600" />
          <div className="text-slate-300 font-medium mb-1">Nenhuma oportunidade ainda</div>
          <div className="text-sm text-slate-500">
            Clique em <b>Sincronizar agora</b> para puxar os leads do Kommo.
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 xl:grid-cols-4 gap-4">
          {STATUS_COLUMNS.filter((c) => (grouped[c.key] ?? []).length > 0).map((col) => (
            <div key={col.key} className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <Badge className={col.color}>{col.label}</Badge>
                <span className="text-xs text-slate-500">{grouped[col.key].length}</span>
              </div>
              <div className="space-y-2 max-h-[70vh] overflow-y-auto pr-1">
                {grouped[col.key].map((row) => (
                  <OpportunityCard key={row.id} row={row} onChange={() => { reload(); reloadKpis(); }} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default AdminKommo;
