// Admin: log de redirecionamentos automáticos do bot para o WhatsApp oficial.
// Cada linha = uma vez em que a IA (Isabela, Elis, Cecilia Retenção ou Cecília)
// devolveu o link https://wa.me/5508005912660. Permite auditar falsos positivos.
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RefreshCw, ExternalLink } from "lucide-react";
import { toast } from "@/hooks/use-toast";

type Row = {
  id: string;
  created_at: string;
  conversation_id: string | null;
  phone: string | null;
  client_name: string | null;
  persona: string | null;
  user_message: string;
  bot_reply: string;
  context: Record<string, unknown> | null;
};

const PERSONAS = [
  { value: "all", label: "Todas as personas" },
  { value: "ISABELA_K2COB", label: "Isabela · K2Cob" },
  { value: "CECILIA_RETENCAO", label: "Cecilia · Retenção Final" },
  { value: "ELIS", label: "Elis · Win-back" },
  { value: "CECILIA", label: "Cecília · VerificaNet" },
];

const personaColor: Record<string, string> = {
  ISABELA_K2COB: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  CECILIA_RETENCAO: "bg-violet-500/15 text-violet-300 border-violet-500/30",
  ELIS: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  CECILIA: "bg-sky-500/15 text-sky-300 border-sky-500/30",
};

export function AdminRedirectLog() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [personaFilter, setPersonaFilter] = useState<string>("all");

  async function load() {
    setLoading(true);
    let q = supabase
      .from("bot_support_redirect_log")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    if (personaFilter !== "all") q = q.eq("persona", personaFilter);
    const { data, error } = await q;
    setLoading(false);
    if (error) {
      toast({ title: "Erro ao carregar log", description: error.message, variant: "destructive" });
      return;
    }
    setRows((data ?? []) as Row[]);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personaFilter]);

  return (
    <Card className="bg-[#0a1020] border-white/10">
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <div>
          <CardTitle className="text-slate-100 flex items-center gap-2">
            <ExternalLink className="w-5 h-5 text-k2-cyan" />
            Redirecionamentos automáticos da IA
          </CardTitle>
          <p className="text-xs text-slate-400 mt-1">
            Registra toda vez que o bot devolveu o link <span className="text-slate-200">https://wa.me/5508005912660</span> para o cliente.
            Use para auditar falsos positivos e ajustar as personas.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={personaFilter} onValueChange={setPersonaFilter}>
            <SelectTrigger className="w-[220px] bg-[#02060f] border-white/10 text-slate-200">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PERSONAS.map((p) => (
                <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" size="sm" onClick={load} disabled={loading} className="border-white/10">
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {rows.length === 0 ? (
          <div className="text-center py-10 text-slate-400 text-sm">
            {loading ? "Carregando…" : "Nenhum redirecionamento registrado ainda."}
          </div>
        ) : (
          <div className="space-y-3">
            {rows.map((r) => (
              <div key={r.id} className="rounded-xl border border-white/10 bg-[#02060f] p-4 hover:border-white/20 transition">
                <div className="flex items-center justify-between gap-3 mb-3">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="outline" className={personaColor[r.persona ?? ""] || "bg-slate-500/15 text-slate-300 border-slate-500/30"}>
                      {r.persona ?? "—"}
                    </Badge>
                    <span className="text-sm text-slate-200 font-medium">{r.client_name ?? "Cliente sem nome"}</span>
                    {r.phone && <span className="text-xs text-slate-500">· {r.phone}</span>}
                  </div>
                  <span className="text-xs text-slate-500">
                    {new Date(r.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}
                  </span>
                </div>

                <div className="grid md:grid-cols-2 gap-3 text-sm">
                  <div>
                    <div className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Cliente disse</div>
                    <div className="rounded-lg bg-white/5 border border-white/10 p-2.5 text-slate-200 whitespace-pre-wrap">
                      {r.user_message}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase tracking-wide text-slate-500 mb-1">Bot respondeu</div>
                    <div className="rounded-lg bg-k2-cyan/5 border border-k2-cyan/20 p-2.5 text-slate-200 whitespace-pre-wrap">
                      {r.bot_reply}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
