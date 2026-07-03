import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { WhatsAppStatusTicks } from "@/components/k2cob/WhatsAppStatusTicks";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

interface Row {
  id: string;
  phone: string;
  ixc_contract_id: string | null;
  ixc_client_id: string | null;
  wa_message_id: string | null;
  wa_status: string | null;
  wa_error: string | null;
  created_at: string;
  client_name: string | null;
  msg_status: string | null;
  delivered_at: string | null;
  read_at: string | null;
  sent_at: string | null;
  failed_reason: string | null;
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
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
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
};

const PAGE_SIZE = 10;

export default function LembreteD1EnviadosModal({ open, onOpenChange, onOpenConversation }: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);

  const load = async () => {
    setLoading(true);
    try {
      const { data: outs } = await (supabase as any)
        .from("lembrete_vencimento_outreach")
        .select("id, phone, ixc_contract_id, ixc_client_id, wa_message_id, wa_status, wa_error, created_at, alvo_id")
        .order("created_at", { ascending: false })
        .limit(500);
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
      const waIds = Array.from(new Set(list.map((r) => r.wa_message_id).filter(Boolean)));
      const statusMap = new Map<string, any>();
      if (waIds.length) {
        const { data: msgs } = await (supabase as any)
          .from("whatsapp_messages")
          .select("wa_message_id, status, delivered_at, read_at, created_at, error_detail")
          .in("wa_message_id", waIds as string[]);
        (msgs ?? []).forEach((m: any) => statusMap.set(m.wa_message_id, m));
      }
      const enriched: Row[] = list.map((r: any) => {
        const m = statusMap.get(r.wa_message_id) || {};
        return {
          id: r.id,
          phone: r.phone,
          ixc_contract_id: r.ixc_contract_id,
          ixc_client_id: r.ixc_client_id,
          wa_message_id: r.wa_message_id,
          wa_status: r.wa_status,
          wa_error: r.wa_error,
          created_at: r.created_at,
          client_name: nameMap.get(r.alvo_id) || null,
          msg_status: m.status ?? r.wa_status,
          delivered_at: m.delivered_at ?? null,
          read_at: m.read_at ?? null,
          sent_at: m.created_at ?? r.created_at,
          failed_reason: m.error_detail ?? r.wa_error,
        };
      });
      setRows(enriched);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setPage(1);
      load();
    }
  }, [open]);

  const total = rows.length;
  const read = rows.filter((r) => (r.msg_status || "").toLowerCase() === "read").length;
  const delivered = rows.filter((r) => ["delivered", "read"].includes((r.msg_status || "").toLowerCase())).length;
  const failed = rows.filter((r) => ["failed", "error"].includes((r.msg_status || "").toLowerCase())).length;

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageStart = (currentPage - 1) * PAGE_SIZE;
  const pageRows = rows.slice(pageStart, pageStart + PAGE_SIZE);


  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl bg-slate-950 border-slate-800 text-slate-100">
        <DialogHeader>
          <DialogTitle className="text-slate-100">Lembretes enviados</DialogTitle>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge className="bg-slate-800 text-slate-100 border-slate-700 hover:bg-slate-800">Total: {total}</Badge>
          <Badge className="bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 hover:bg-cyan-500/15">Entregues: {delivered}</Badge>
          <Badge className="bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/15">Lidas: {read}</Badge>
          {failed > 0 && <Badge variant="destructive">Falhas: {failed}</Badge>}
          <div className="ml-auto">
            <Button variant="ghost" size="sm" onClick={load} disabled={loading} className="text-slate-300 hover:text-white hover:bg-slate-800">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            </Button>
          </div>
        </div>

        <ScrollArea className="h-[60vh] rounded border border-slate-800">
          <Table>
            <TableHeader className="sticky top-0 bg-slate-900">
              <TableRow className="border-slate-800 hover:bg-transparent">
                <TableHead className="w-[52px] text-slate-400">Status</TableHead>
                <TableHead className="text-slate-400">Cliente</TableHead>
                <TableHead className="text-slate-400">Telefone</TableHead>
                <TableHead className="text-slate-400">Contrato</TableHead>
                <TableHead className="text-slate-400">Enviada em</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && rows.length === 0 && (
                <TableRow className="border-slate-800">
                  <TableCell colSpan={5} className="text-center text-slate-500 py-8">
                    <Loader2 className="h-4 w-4 animate-spin inline mr-2" /> Carregando…
                  </TableCell>
                </TableRow>
              )}
              {!loading && rows.length === 0 && (
                <TableRow className="border-slate-800">
                  <TableCell colSpan={5} className="text-center text-slate-500 py-8">
                    Nenhum envio registrado.
                  </TableCell>
                </TableRow>
              )}
              {pageRows.map((r) => (
                <TableRow
                  key={r.id}
                  className="border-slate-800 hover:bg-slate-800/60 cursor-pointer"
                  onClick={() => onOpenConversation?.({ phone: r.phone, clientName: r.client_name })}
                >
                  <TableCell>
                    <WhatsAppStatusTicks
                      status={r.msg_status || "sent"}
                      sentAt={r.sent_at}
                      deliveredAt={r.delivered_at}
                      readAt={r.read_at}
                      failedReason={r.failed_reason}
                    />
                  </TableCell>
                  <TableCell className="max-w-[260px] truncate text-slate-100">
                    {r.client_name || <span className="text-slate-500">—</span>}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-slate-300">{fmtPhone(r.phone)}</TableCell>
                  <TableCell className="font-mono text-xs text-slate-300">{r.ixc_contract_id || "—"}</TableCell>
                  <TableCell className="text-xs text-slate-500">{fmtDate(r.created_at)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </ScrollArea>

        {total > 0 && (
          <div className="flex items-center justify-between text-xs text-slate-400 pt-2">
            <span>
              Mostrando {pageStart + 1}–{Math.min(pageStart + PAGE_SIZE, total)} de {total}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
                className="text-slate-300 hover:text-white hover:bg-slate-800"
              >
                Anterior
              </Button>
              <span className="text-slate-300">
                Página {currentPage} / {totalPages}
              </span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages}
                className="text-slate-300 hover:text-white hover:bg-slate-800"
              >
                Próxima
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
