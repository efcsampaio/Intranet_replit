import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Gift, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";

type OutreachRow = {
  id: string;
  phone: string;
  status: string | null;
  button_clicked: string | null;
  sent_at: string;
  replied_at: string | null;
  renovacao_id: string | null;
  ixc_contrato_id: number | null;
};

type ContratoRow = {
  id: string;
  cliente_nome: string | null;
  ixc_contrato_id: number | null;
  plano_nome: string | null;
  status_negociacao: string | null;
  data_renovacao_efetiva: string | null;
  assinatura_recusada_at: string | null;
  renovacao_cooldown_until: string | null;
};

type MergedLead = OutreachRow & { contrato: ContratoRow | null };

const CAMPAIGN_LABEL = "Piloto Assinatura 72h+";

export default function Assinatura72hPilotCard() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<MergedLead[]>([]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      // Últimos 7 dias de disparos do template piloto
      const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const PAGE = 1000;
      const outs: OutreachRow[] = [];
      for (let offset = 0; ; offset += PAGE) {
        const { data: page, error } = await (supabase as any)
          .from("renovacao_outreach")
          .select("id, phone, status, button_clicked, sent_at, replied_at, renovacao_id, ixc_contrato_id")
          .eq("template_name", "renov_ia_assinatura_72h")
          .gte("sent_at", since)
          .order("sent_at", { ascending: false })
          .range(offset, offset + PAGE - 1);
        if (error) {
          console.warn("[assinatura72h] load outreach failed:", error.message);
          if (!cancelled) { setRows([]); setLoading(false); }
          return;
        }
        const chunk = (page ?? []) as OutreachRow[];
        outs.push(...chunk);
        if (chunk.length < PAGE) break;
      }
      // Dedup por telefone: mantém apenas o disparo mais recente por número
      // (evita inflar contagem quando o mesmo telefone recebeu múltiplas tentativas)
      const seen = new Set<string>();
      const dedupOuts: OutreachRow[] = [];
      for (const o of outs) {
        const key = String(o.phone || "").replace(/\D/g, "").slice(-11);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        dedupOuts.push(o);
      }
      const ids = Array.from(new Set(dedupOuts.map((o) => o.renovacao_id).filter(Boolean))) as string[];
      let contratos: ContratoRow[] = [];
      if (ids.length) {
        const { data: crs } = await (supabase as any)
          .from("contratos_renovacao")
          .select("id, cliente_nome, ixc_contrato_id, plano_nome, status_negociacao, data_renovacao_efetiva, assinatura_recusada_at, renovacao_cooldown_until")
          .in("id", ids);
        contratos = (crs ?? []) as ContratoRow[];
      }
      const byId = new Map(contratos.map((c) => [c.id, c]));
      const merged: MergedLead[] = dedupOuts.map((o) => ({
        ...o,
        contrato: o.renovacao_id ? byId.get(o.renovacao_id) ?? null : null,
      }));
      if (!cancelled) { setRows(merged); setLoading(false); }
    };
    load();
    return () => { cancelled = true; };
  }, [open]);

  // "Renovado" atribuível ao piloto = renovação efetivada no IXC APÓS o disparo do template.
  // status_negociacao='renovado' sozinho não serve, pois muitos contratos já constavam como
  // renovados por eventos antigos do IXC antes do disparo.
  const isAttributableRenovado = (r: MergedLead): boolean => {
    if (r.contrato?.status_negociacao !== "renovado") return false;
    const efet = r.contrato?.data_renovacao_efetiva;
    if (!efet) return false;
    return new Date(efet).getTime() >= new Date(r.sent_at).getTime();
  };

  const stats = useMemo(() => {
    const total = rows.length;
    const renovados = rows.filter(isAttributableRenovado).length;
    const recusas = rows.filter((r) => r.button_clicked === "recusa_presente" || r.contrato?.assinatura_recusada_at).length;
    const emNegociacao = rows.filter((r) => r.button_clicked === "assinar_agora" && !isAttributableRenovado(r)).length;
    const semResposta = rows.filter((r) => !r.button_clicked && !r.replied_at).length;
    return { total, renovados, recusas, emNegociacao, semResposta };
  }, [rows]);

  const statusBadge = (r: MergedLead) => {
    if (isAttributableRenovado(r)) {
      return <Badge className="bg-emerald-500/15 text-emerald-300 border-emerald-500/30">Renovado</Badge>;
    }
    if (r.button_clicked === "recusa_presente" || r.contrato?.assinatura_recusada_at) {
      return <Badge className="bg-rose-500/15 text-rose-300 border-rose-500/30">Recusou · cool 120d</Badge>;
    }
    if (r.button_clicked === "assinar_agora") {
      return <Badge className="bg-cyan-500/15 text-cyan-300 border-cyan-500/30">Assinar Agora</Badge>;
    }
    if (r.replied_at) {
      return <Badge className="bg-amber-500/15 text-amber-300 border-amber-500/30">Respondeu</Badge>;
    }
    return <Badge className="bg-slate-500/15 text-slate-300 border-slate-500/30">Enviado · sem resposta</Badge>;
  };

  return (
    <>
      <Card
        className="p-4 bg-slate-900/70 border border-fuchsia-500/30 cursor-pointer hover:border-fuchsia-400/60 hover:bg-fuchsia-500/5 transition-colors"
        onClick={() => setOpen(true)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpen(true); } }}
      >
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] uppercase tracking-wider text-fuchsia-300/80 font-medium">{CAMPAIGN_LABEL}</span>
          <span className="h-7 w-7 rounded-md border flex items-center justify-center text-fuchsia-300 bg-fuchsia-500/10 border-fuchsia-500/20">
            <Gift className="h-4 w-4" />
          </span>
        </div>
        <div className="text-2xl font-bold mt-1 text-fuchsia-300">{stats.total}</div>
        <div className="text-[11px] text-slate-500 mt-1">
          {stats.renovados} renovados · {stats.recusas} recusas · {stats.emNegociacao} negociando
        </div>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl bg-slate-950 border-slate-800 text-slate-100">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Gift className="h-5 w-5 text-fuchsia-300" />
              {CAMPAIGN_LABEL} — últimos 7 dias
            </DialogTitle>
          </DialogHeader>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mb-3">
            <MiniStat label="Disparados" value={stats.total} tone="fuchsia" />
            <MiniStat label="Renovados" value={stats.renovados} tone="emerald" />
            <MiniStat label="Negociando" value={stats.emNegociacao} tone="cyan" />
            <MiniStat label="Recusas" value={stats.recusas} tone="rose" />
            <MiniStat label="Sem resposta" value={stats.semResposta} tone="slate" />
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-10 text-slate-400 text-sm gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando pilotos...
            </div>
          ) : rows.length === 0 ? (
            <div className="text-center py-10 text-slate-500 text-sm">Nenhum disparo do piloto nos últimos 7 dias.</div>
          ) : (
            <div className="max-h-[420px] overflow-y-auto border border-slate-800 rounded-md">
              <table className="w-full text-sm">
                <thead className="bg-slate-900 text-slate-400 text-[11px] uppercase sticky top-0">
                  <tr>
                    <th className="text-left px-3 py-2">Cliente</th>
                    <th className="text-left px-3 py-2">Contrato</th>
                    <th className="text-left px-3 py-2">Enviado</th>
                    <th className="text-left px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} className="border-t border-slate-800 hover:bg-slate-900/60">
                      <td className="px-3 py-2">
                        <div className="text-slate-100">{r.contrato?.cliente_nome ?? "—"}</div>
                        <div className="text-[11px] text-slate-500">{r.phone}</div>
                      </td>
                      <td className="px-3 py-2 text-slate-300">
                        {r.ixc_contrato_id ?? r.contrato?.ixc_contrato_id ?? "—"}
                      </td>
                      <td className="px-3 py-2 text-slate-400 text-xs">
                        {formatDistanceToNow(new Date(r.sent_at), { addSuffix: true, locale: ptBR })}
                      </td>
                      <td className="px-3 py-2">{statusBadge(r)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="text-[11px] text-slate-500 mt-2 leading-relaxed">
            Fluxo automático: <b>Assinar Agora</b> → passa para a Cecília com passo-a-passo; assinatura detectada no IXC entra em <b>Renovados (IA)</b> e encerra o atendimento.
            <b> Não quero o presente</b> → reverte plano, aplica cooldown de 120 dias e encerra a conversa.
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function MiniStat({ label, value, tone }: { label: string; value: number; tone: "fuchsia" | "emerald" | "cyan" | "rose" | "slate" }) {
  const toneCls: Record<string, string> = {
    fuchsia: "text-fuchsia-300 border-fuchsia-500/30 bg-fuchsia-500/5",
    emerald: "text-emerald-300 border-emerald-500/30 bg-emerald-500/5",
    cyan: "text-cyan-300 border-cyan-500/30 bg-cyan-500/5",
    rose: "text-rose-300 border-rose-500/30 bg-rose-500/5",
    slate: "text-slate-300 border-slate-500/30 bg-slate-500/5",
  };
  return (
    <div className={`rounded-md border px-3 py-2 ${toneCls[tone]}`}>
      <div className="text-[10px] uppercase tracking-wider opacity-80">{label}</div>
      <div className="text-lg font-bold">{value}</div>
    </div>
  );
}
