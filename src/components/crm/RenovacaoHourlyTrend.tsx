import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Loader2, TrendingUp } from "lucide-react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { supabase } from "@/integrations/supabase/client";

// Início do dia em SP (UTC-3) em ISO UTC
function startOfTodaySaoPauloISO(): string {
  const now = new Date();
  const sp = new Date(now.getTime() - 3 * 3600_000);
  const y = sp.getUTCFullYear(), m = sp.getUTCMonth(), d = sp.getUTCDate();
  return new Date(Date.UTC(y, m, d, 3, 0, 0)).toISOString();
}

// Hora do dia (0-23) no fuso SP a partir de um ISO UTC
function hourInSP(iso: string): number {
  const t = new Date(iso).getTime() - 3 * 3600_000;
  return new Date(t).getUTCHours();
}

type Row = { hora: string; disparos: number; interacoes: number; renovacoes: number };

export function RenovacaoHourlyTrend() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const startISO = startOfTodaySaoPauloISO();

        const [outsRes, renovRes] = await Promise.all([
          supabase
            .from("renovacao_outreach")
            .select("phone, sent_at, status")
            .gte("sent_at", startISO)
            .eq("persona", "Cecilia")
            .limit(5000),
          supabase
            .from("contratos_renovacao")
            .select("id, ultimo_contato_at")
            .eq("status_negociacao", "renovado")
            .gte("ultimo_contato_at", startISO)
            .limit(5000),
        ]);

        const outs = (outsRes.data ?? []) as Array<{ phone: string | null; sent_at: string | null; status: string | null }>;
        const okPhones = Array.from(new Set(
          outs.filter(o => o.status && o.status !== "failed" && o.status !== "pending").map(o => o.phone).filter(Boolean) as string[]
        ));

        // Interações: 1ª mensagem inbound por conversa hoje na fila renov_ia
        let interHours: number[] = [];
        if (okPhones.length) {
          const { data: convs } = await supabase
            .from("whatsapp_conversations")
            .select("id, phone")
            .in("phone", okPhones)
            .eq("queue_key", "renov_ia");
          const convIds = (convs ?? []).map((c: any) => c.id);
          if (convIds.length) {
            const { data: msgs } = await supabase
              .from("whatsapp_messages")
              .select("conversation_id, created_at, role")
              .in("conversation_id", convIds)
              .in("role", ["user", "client"])
              .gte("created_at", startISO)
              .order("created_at", { ascending: true })
              .limit(20000);
            const firstByConv = new Map<string, string>();
            for (const m of (msgs ?? []) as Array<{ conversation_id: string; created_at: string }>) {
              if (!firstByConv.has(m.conversation_id)) firstByConv.set(m.conversation_id, m.created_at);
            }
            interHours = Array.from(firstByConv.values()).map(hourInSP);
          }
        }

        const buckets = new Array(24).fill(0).map((_, h) => ({
          hora: `${String(h).padStart(2, "0")}h`,
          disparos: 0,
          interacoes: 0,
          renovacoes: 0,
        })) as Row[];

        for (const o of outs) {
          if (!o.sent_at) continue;
          buckets[hourInSP(o.sent_at)].disparos++;
        }
        for (const h of interHours) buckets[h].interacoes++;
        for (const r of (renovRes.data ?? []) as Array<{ ultimo_contato_at: string | null }>) {
          if (!r.ultimo_contato_at) continue;
          buckets[hourInSP(r.ultimo_contato_at)].renovacoes++;
        }

        if (!cancelled) setRows(buckets);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Recorte no intervalo comercial (mostra da 1ª hora com dado até a atual em SP)
  const visible = useMemo(() => {
    if (!rows) return [];
    const firstIdx = rows.findIndex(r => r.disparos + r.interacoes + r.renovacoes > 0);
    const nowSpH = new Date(Date.now() - 3 * 3600_000).getUTCHours();
    const start = Math.max(0, firstIdx === -1 ? 9 : Math.min(firstIdx, 9));
    const end = Math.max(nowSpH, 18);
    return rows.slice(start, Math.min(24, end + 1));
  }, [rows]);

  return (
    <Card className="p-4 bg-slate-950/60 border-white/10">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2 text-slate-200">
          <TrendingUp className="h-4 w-4 text-cyan-300" />
          <span className="text-sm font-semibold">Tendência do dia (SP)</span>
        </div>
        <span className="text-[10px] uppercase tracking-wide text-slate-400">Disparos · Interações · Renovações</span>
      </div>
      {loading ? (
        <div className="h-56 flex items-center justify-center text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin mr-2" /> Carregando…
        </div>
      ) : (
        <div className="h-56 w-full">
          <ResponsiveContainer>
            <LineChart data={visible} margin={{ top: 6, right: 12, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
              <XAxis dataKey="hora" stroke="rgba(255,255,255,0.5)" fontSize={11} tickLine={false} axisLine={false} />
              <YAxis stroke="rgba(255,255,255,0.5)" fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip
                contentStyle={{ background: "#0f172a", border: "1px solid rgba(255,255,255,0.1)", borderRadius: 8, fontSize: 12 }}
                labelStyle={{ color: "#e2e8f0" }}
              />
              <Legend wrapperStyle={{ fontSize: 11, color: "#cbd5e1" }} />
              <Line type="monotone" dataKey="disparos" name="Disparos" stroke="#22d3ee" strokeWidth={2} dot={{ r: 2 }} activeDot={{ r: 4 }} />
              <Line type="monotone" dataKey="interacoes" name="Interações" stroke="#facc15" strokeWidth={2} dot={{ r: 2 }} activeDot={{ r: 4 }} />
              <Line type="monotone" dataKey="renovacoes" name="Renovações" stroke="#e879f9" strokeWidth={2} dot={{ r: 2 }} activeDot={{ r: 4 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

export default RenovacaoHourlyTrend;
