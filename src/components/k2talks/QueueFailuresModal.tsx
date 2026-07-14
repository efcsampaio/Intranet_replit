import { useEffect, useState } from "react";
import * as XLSX from "xlsx";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, RefreshCw, Download, AlertTriangle, Sparkles } from "lucide-react";

interface FailRow {
  id: string;
  phone: string;
  client_name: string | null;
  ixc_contract_id: string | null;
  ixc_client_id: string | null;
  error: string | null;
  created_at: string;
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  queueKey: string;
  conversationsTable: string;
  onOpenConversation?: (info: { phone: string; clientName: string | null }) => void;
}

const fmtPhone = (p: string) => {
  const d = (p || "").replace(/\D/g, "");
  if (d.length === 13) return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  if (d.length === 12) return `+${d.slice(0, 2)} (${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`;
  return p;
};

const fmtDate = (iso: string) => {
  try {
    return new Date(iso).toLocaleString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
      year: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
};

export default function QueueFailuresModal({
  open,
  onOpenChange,
  queueKey,
  conversationsTable,
  onOpenConversation,
}: Props) {
  const [rows, setRows] = useState<FailRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");

  const normalize = (s: string | null | undefined) =>
    (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const digits = (s: string | null | undefined) => (s || "").replace(/\D/g, "");


  const load = async () => {
    setLoading(true);
    try {
      let out: FailRow[] = [];

      if (queueKey === "lembrete_d1") {
        // fonte: lembrete_vencimento_outreach com wa_status de erro
        const { data: outs } = await (supabase as any)
          .from("lembrete_vencimento_outreach")
          .select("id, phone, ixc_contract_id, ixc_client_id, wa_message_id, wa_status, wa_error, created_at, alvo_id")
          .in("wa_status", ["failed", "error"])
          .order("created_at", { ascending: false })
          .limit(2000);
        const list = (outs as any[]) ?? [];
        const alvoIds = Array.from(new Set(list.map((r) => r.alvo_id).filter(Boolean)));
        const nameMap = new Map<string, string>();
        if (alvoIds.length) {
          const { data: alvos } = await (supabase as any)
            .from("lembrete_vencimento_alvo")
            .select("id, client_name")
            .in("id", alvoIds);
          (alvos ?? []).forEach((a: any) => nameMap.set(a.id, a.client_name || ""));
        }
        out = list.map((r: any) => ({
          id: r.id,
          phone: r.phone,
          client_name: nameMap.get(r.alvo_id) || null,
          ixc_contract_id: r.ixc_contract_id,
          ixc_client_id: r.ixc_client_id,
          error: r.wa_error || null,
          created_at: r.created_at,
        }));
      } else if (conversationsTable === "whatsapp_conversations") {
        // fonte: whatsapp_messages.status='failed' cruzando com conversas da fila
        const { data: convs } = await (supabase as any)
          .from("whatsapp_conversations")
          .select("id, phone, client_name")
          .eq("queue_key", queueKey)
          .limit(20000);
        const convList = (convs as any[]) ?? [];
        if (convList.length === 0) {
          setRows([]);
          return;
        }
        const convById = new Map<string, any>();
        convList.forEach((c) => convById.set(c.id, c));
        const convIds = convList.map((c) => c.id);
        // paginado (in-list até 1000)
        const chunks: string[][] = [];
        for (let i = 0; i < convIds.length; i += 500) chunks.push(convIds.slice(i, i + 500));
        const allMsgs: any[] = [];
        for (const chunk of chunks) {
          const { data: msgs } = await (supabase as any)
            .from("whatsapp_messages")
            .select("id, conversation_id, error_detail, created_at, status")
            .in("conversation_id", chunk)
            .in("status", ["failed", "error"])
            .order("created_at", { ascending: false })
            .limit(2000);
          (msgs ?? []).forEach((m: any) => allMsgs.push(m));
        }
        out = allMsgs.map((m: any) => {
          const c = convById.get(m.conversation_id) || {};
          return {
            id: m.id,
            phone: c.phone || "",
            client_name: c.client_name || null,
            ixc_contract_id: null,
            ixc_client_id: null,
            error: m.error_detail || null,
            created_at: m.created_at,
          };
        });
      } else if (conversationsTable === "k2cob_conversations") {
        const { data: convs } = await (supabase as any)
          .from("k2cob_conversations")
          .select("id, phone, client_name, status, updated_at")
          .in("status", ["falha_envio", "failed", "erro_envio"])
          .order("updated_at", { ascending: false })
          .limit(2000);
        out = ((convs as any[]) ?? []).map((c: any) => ({
          id: c.id,
          phone: c.phone,
          client_name: c.client_name,
          ixc_contract_id: null,
          ixc_client_id: null,
          error: c.status,
          created_at: c.updated_at,
        }));
      }

      setRows(out);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, queueKey]);

  const exportXlsx = () => {
    const data = rows.map((r) => ({
      Cliente: r.client_name || "",
      Telefone: fmtPhone(r.phone),
      "Telefone (E.164)": (r.phone || "").replace(/\D/g, ""),
      Contrato: r.ixc_contract_id || "",
      "ID Cliente IXC": r.ixc_client_id || "",
      Erro: r.error || "",
      "Falha em": fmtDate(r.created_at),
    }));
    const ws = XLSX.utils.json_to_sheet(data);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Falhas");
    const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
    XLSX.writeFile(wb, `falhas-${queueKey}-${stamp}.xlsx`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl bg-slate-950 border-slate-800 text-slate-100">
        <DialogHeader>
          <DialogTitle className="text-slate-100 flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-rose-400" />
            Falhas / Enriquecer — {queueKey}
          </DialogTitle>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge className="bg-rose-500/15 text-rose-300 border border-rose-500/30 hover:bg-rose-500/15">
            {rows.length} contato(s) com falha
          </Badge>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome ou telefone..."
            className="h-8 w-[240px] rounded-md bg-white/5 border border-white/10 text-xs px-2 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-500/40"
          />
          <div className="ml-auto flex items-center gap-2">

            <Button
              variant="outline"
              size="sm"
              disabled
              className="h-8 text-xs border-slate-700 bg-slate-900 text-slate-500 gap-1.5"
              title="Integração com Lemit Dados será ativada em breve"
            >
              <Sparkles className="h-3.5 w-3.5" /> Enriquecer via Lemit (em breve)
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={exportXlsx}
              disabled={rows.length === 0}
              className="h-8 text-xs border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 gap-1.5"
            >
              <Download className="h-3.5 w-3.5" /> Exportar XLSX
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={load}
              disabled={loading}
              className="h-8 text-slate-300 hover:text-white hover:bg-slate-800"
            >
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            </Button>
          </div>
        </div>

        <ScrollArea className="h-[60vh] rounded border border-slate-800">
          <Table>
            <TableHeader className="sticky top-0 bg-slate-900">
              <TableRow className="border-slate-800 hover:bg-transparent">
                <TableHead className="text-slate-400">Cliente</TableHead>
                <TableHead className="text-slate-400">Telefone</TableHead>
                <TableHead className="text-slate-400">Contrato</TableHead>
                <TableHead className="text-slate-400">Motivo</TableHead>
                <TableHead className="text-slate-400">Quando</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(() => {
                const q = normalize(search.trim());
                const dq = digits(search);
                const filtered = search.trim()
                  ? rows.filter(
                      (r) =>
                        normalize(r.client_name).includes(q) ||
                        (dq.length > 0 && digits(r.phone).includes(dq)),
                    )
                  : rows;
                if (loading && rows.length === 0) {
                  return (
                    <TableRow className="border-slate-800">
                      <TableCell colSpan={5} className="text-center text-slate-500 py-8">
                        <Loader2 className="h-4 w-4 animate-spin inline mr-2" /> Carregando…
                      </TableCell>
                    </TableRow>
                  );
                }
                if (!loading && filtered.length === 0) {
                  return (
                    <TableRow className="border-slate-800">
                      <TableCell colSpan={5} className="text-center text-slate-500 py-8">
                        {rows.length === 0 ? "Nenhuma falha registrada nesta fila." : "Nenhum resultado para a busca."}
                      </TableCell>
                    </TableRow>
                  );
                }
                return filtered.map((r) => (
                  <TableRow
                    key={r.id}
                    className="border-slate-800 hover:bg-slate-800/60 cursor-pointer"
                    onClick={() => onOpenConversation?.({ phone: r.phone, clientName: r.client_name })}
                  >
                    <TableCell className="text-slate-100 max-w-[260px] truncate">
                      {r.client_name || <span className="text-slate-500">—</span>}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-slate-300">{fmtPhone(r.phone)}</TableCell>
                    <TableCell className="font-mono text-xs text-slate-300">{r.ixc_contract_id || "—"}</TableCell>
                    <TableCell className="text-xs text-rose-300 max-w-[320px] truncate" title={r.error || ""}>
                      {r.error || "—"}
                    </TableCell>
                    <TableCell className="text-xs text-slate-500">{fmtDate(r.created_at)}</TableCell>
                  </TableRow>
                ));
              })()}
            </TableBody>

          </Table>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
