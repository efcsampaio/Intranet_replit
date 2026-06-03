import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { Loader2, ChevronLeft, ChevronRight, FileSpreadsheet, FileDown } from "lucide-react";
import * as XLSX from "xlsx";

const fmtMoney = (n: number) =>
  Number(n ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });

export interface AlvoListFilter {
  statusLabel: "bloqueio_auto" | "em_atraso";
  minDias?: number;
  maxDias?: number; // inclusive
  tenure?: "novo" | "fiel"; // novo: <12 meses, fiel: >=12 meses
  title: string;
  hint?: string;
}

interface Row {
  ixc_contract_id: string;
  client_name: string | null;
  valor_em_aberto: number | null;
  dias_atraso: number | null;
  data_ativacao: string | null;
}

const PAGE_SIZE = 10;

function exportRows(rows: Row[], title: string, fmt: "csv" | "xlsx") {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - 12);
  const data = rows.map((r) => {
    const ativ = r.data_ativacao ? new Date(r.data_ativacao) : null;
    const isFiel = ativ && !Number.isNaN(ativ.getTime()) && ativ < cutoff;
    return {
      Cliente: r.client_name ?? "",
      Contrato: r.ixc_contract_id,
      Base: ativ ? (isFiel ? "Fiel (>=12m)" : "Novo (<12m)") : "",
      Ativacao: ativ ? ativ.toLocaleDateString("pt-BR") : "",
      "Em aberto (R$)": Number(r.valor_em_aberto ?? 0),
      "Dias atraso": r.dias_atraso ?? 0,
    };
  });
  const safe = title.replace(/[^\w\-]+/g, "_").slice(0, 80);
  const stamp = new Date().toISOString().slice(0, 10);
  const ws = XLSX.utils.json_to_sheet(data);
  if (fmt === "csv") {
    const csv = XLSX.utils.sheet_to_csv(ws, { FS: ";" });
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    triggerDownload(blob, `${safe}_${stamp}.csv`);
  } else {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Contratos");
    const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" });
    triggerDownload(new Blob([buf], { type: "application/octet-stream" }), `${safe}_${stamp}.xlsx`);
  }
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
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
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  useEffect(() => {
    if (!open || !filter) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setRows([]);
      setPage(1);
      setSearch("");
      let q = supabase
        .from("k2cob_contratos_alvo" as any)
        .select("ixc_contract_id,client_name,valor_em_aberto,dias_atraso,data_ativacao")
        .eq("status_label", filter.statusLabel)
        .order("dias_atraso", { ascending: false })
        .limit(2000);
      if (filter.minDias != null) q = q.gte("dias_atraso", filter.minDias);
      if (filter.maxDias != null) q = q.lte("dias_atraso", filter.maxDias);
      if (filter.tenure) {
        const cutoff = new Date();
        cutoff.setMonth(cutoff.getMonth() - 12);
        const iso = cutoff.toISOString().slice(0, 10);
        if (filter.tenure === "novo") q = q.gte("data_ativacao", iso);
        else q = q.lt("data_ativacao", iso);
      }
      const { data, error } = await q;
      if (cancelled) return;
      if (!error && data) setRows(data as any);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, filter]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    if (!s) return rows;
    return rows.filter((r) => (r.client_name ?? "").toLowerCase().includes(s));
  }, [rows, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paginated = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl bg-slate-950 border-white/10 text-slate-100">
        <DialogHeader>
          <DialogTitle className="text-slate-100">{filter?.title ?? ""}</DialogTitle>
          {filter?.hint && (
            <DialogDescription className="text-slate-400">{filter.hint}</DialogDescription>
          )}
        </DialogHeader>

        <div className="flex items-center gap-2 mb-2">
          <Input
            placeholder="Buscar cliente por nome..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            className="bg-slate-900 border-white/10 text-slate-100 placeholder:text-slate-500"
          />
          <div className="text-xs text-slate-400 whitespace-nowrap">
            {loading ? "Carregando..." : `${filtered.length} contrato(s)`}
          </div>
          <button
            type="button"
            onClick={() => exportRows(filtered, filter?.title ?? "contratos", "csv")}
            disabled={loading || filtered.length === 0}
            className="inline-flex items-center h-8 px-2.5 rounded-md border border-white/10 bg-slate-900 text-slate-200 text-xs hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
            title="Exportar CSV"
          >
            <FileDown className="h-3.5 w-3.5 mr-1" /> CSV
          </button>
          <button
            type="button"
            onClick={() => exportRows(filtered, filter?.title ?? "contratos", "xlsx")}
            disabled={loading || filtered.length === 0}
            className="inline-flex items-center h-8 px-2.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 text-xs hover:bg-emerald-500/20 disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
            title="Exportar XLSX"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 mr-1" /> XLSX
          </button>
        </div>

        <div className="max-h-[60vh] overflow-auto rounded-md border border-white/10">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-slate-900/95 text-slate-300">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Cliente</th>
                <th className="text-left px-3 py-2 font-medium">Base</th>
                <th className="text-right px-3 py-2 font-medium">Em aberto</th>
                <th className="text-right px-3 py-2 font-medium">Dias atraso</th>
              </tr>
            </thead>
            <tbody>
              {loading && (
                <tr>
                  <td colSpan={4} className="px-3 py-8 text-center text-slate-400">
                    <Loader2 className="inline h-4 w-4 animate-spin mr-2" />
                    Carregando contratos...
                  </td>
                </tr>
              )}
              {!loading && paginated.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-3 py-8 text-center text-slate-500">
                    Nenhum contrato encontrado neste filtro.
                  </td>
                </tr>
              )}
              {!loading &&
                paginated.map((r) => {
                  const ativ = r.data_ativacao ? new Date(r.data_ativacao) : null;
                  const cutoff = new Date();
                  cutoff.setMonth(cutoff.getMonth() - 12);
                  const isFiel = ativ && !Number.isNaN(ativ.getTime()) && ativ < cutoff;
                  return (
                  <tr
                    key={r.ixc_contract_id}
                    className="border-t border-white/5 hover:bg-slate-900/50"
                  >
                    <td className="px-3 py-2 text-slate-100">{r.client_name ?? "—"}</td>
                    <td className="px-3 py-2">
                      {ativ ? (
                        <span
                          className={`inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium border ${
                            isFiel
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                              : "border-sky-500/30 bg-sky-500/10 text-sky-300"
                          }`}
                          title={`Ativação: ${ativ.toLocaleDateString("pt-BR")}`}
                        >
                          {isFiel ? "Fiel (≥12m)" : "Novo (<12m)"}
                        </span>
                      ) : (
                        <span className="text-slate-500 text-[10px]">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right text-emerald-400 font-medium">
                      {fmtMoney(Number(r.valor_em_aberto ?? 0))}
                    </td>
                    <td className="px-3 py-2 text-right text-amber-300">
                      {r.dias_atraso ?? 0}
                    </td>
                  </tr>
                  );
                })}
            </tbody>
          </table>
        </div>

        {!loading && filtered.length > 0 && (
          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-slate-400">
              Página {currentPage} de {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
                className="inline-flex items-center justify-center h-8 px-3 rounded-md border border-white/10 bg-slate-900 text-slate-200 text-sm hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronLeft className="h-4 w-4 mr-1" />
                Anterior
              </button>
              <button
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages}
                className="inline-flex items-center justify-center h-8 px-3 rounded-md border border-white/10 bg-slate-900 text-slate-200 text-sm hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Próxima
                <ChevronRight className="h-4 w-4 ml-1" />
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
