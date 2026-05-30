import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { Loader2 } from "lucide-react";

const fmtMoney = (n: number) =>
  Number(n ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });

export interface AlvoListFilter {
  statusLabel: "bloqueio_auto" | "em_atraso";
  minDias?: number;
  maxDias?: number; // inclusive
  title: string;
  hint?: string;
}

interface Row {
  ixc_contract_id: string;
  client_name: string | null;
  plano: string | null;
  plano_valor: number | null;
  valor_em_aberto: number | null;
  dias_atraso: number | null;
}

export default function K2CobAlvoListDialog({
  open,
  onOpenChange,
  filter,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  filter: AlvoListFilter | null;
}) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !filter) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setRows([]);
      let q = supabase
        .from("k2cob_contratos_alvo" as any)
        .select("ixc_contract_id,client_name,plano,plano_valor,valor_em_aberto,dias_atraso")
        .eq("status_label", filter.statusLabel)
        .order("dias_atraso", { ascending: false })
        .limit(2000);
      if (filter.minDias != null) q = q.gte("dias_atraso", filter.minDias);
      if (filter.maxDias != null) q = q.lte("dias_atraso", filter.maxDias);
      const { data, error } = await q;
      if (cancelled) return;
      if (!error && data) setRows(data as any);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, filter]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl bg-slate-950 border-white/10 text-slate-100">
        <DialogHeader>
          <DialogTitle className="text-slate-100">{filter?.title ?? ""}</DialogTitle>
          {filter?.hint && (
            <DialogDescription className="text-slate-400">{filter.hint}</DialogDescription>
          )}
        </DialogHeader>

        <div className="text-xs text-slate-400 mb-2">
          {loading ? "Carregando..." : `${rows.length} contrato(s)`}
        </div>

        <div className="max-h-[60vh] overflow-auto rounded-md border border-white/10">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-900/95 text-slate-300">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Cliente</th>
                <th className="text-left px-3 py-2 font-medium">Plano</th>
                <th className="text-right px-3 py-2 font-medium">Valor plano</th>
                <th className="text-right px-3 py-2 font-medium">Em aberto</th>
                <th className="text-right px-3 py-2 font-medium">Dias atraso</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-slate-400">
                    <Loader2 className="inline h-4 w-4 animate-spin mr-2" />
                    Carregando contratos...
                  </td>
                </tr>
              )}
              {!loading && rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-slate-500">
                    Nenhum contrato encontrado neste filtro.
                  </td>
                </tr>
              )}
              {!loading &&
                rows.map((r) => (
                  <tr
                    key={r.ixc_contract_id}
                    className="border-t border-white/5 hover:bg-slate-900/50"
                  >
                    <td className="px-3 py-2 text-slate-100">{r.client_name ?? "—"}</td>
                    <td className="px-3 py-2 text-slate-300">{r.plano ?? "—"}</td>
                    <td className="px-3 py-2 text-right text-slate-300">
                      {fmtMoney(Number(r.plano_valor ?? 0))}
                    </td>
                    <td className="px-3 py-2 text-right text-emerald-400 font-medium">
                      {fmtMoney(Number(r.valor_em_aberto ?? 0))}
                    </td>
                    <td className="px-3 py-2 text-right text-amber-300">
                      {r.dias_atraso ?? 0}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </DialogContent>
    </Dialog>
  );
}
