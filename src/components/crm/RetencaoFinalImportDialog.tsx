import { useState } from "react";
import * as XLSX from "xlsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Upload, FileSpreadsheet, AlertCircle, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { importRetencaoXlsxRows } from "@/hooks/useRetencaoFinal";

interface ParsedRow {
  nome: string;
  motivo: string;
  telefone?: string;
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onImported?: () => void;
}

const NOME_KEYS = ["nome", "cliente", "name", "razao", "razão", "client_name"];
const MOTIVO_KEYS = ["motivo", "razao_cancelamento", "razão", "reason", "cancellation_reason"];
const TEL_KEYS = ["telefone", "whatsapp", "celular", "phone", "fone"];

function pickKey(row: Record<string, any>, candidates: string[]): string | undefined {
  const keys = Object.keys(row);
  for (const k of keys) {
    const norm = k.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
    if (candidates.includes(norm)) return k;
  }
  return undefined;
}

export default function RetencaoFinalImportDialog({ open, onOpenChange, onImported }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [parsed, setParsed] = useState<ParsedRow[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function handleFile(f: File) {
    setFile(f);
    setParseError(null);
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: "array" });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const json = XLSX.utils.sheet_to_json<Record<string, any>>(ws, { defval: "" });
        if (!json.length) { setParseError("Planilha vazia"); setParsed([]); return; }
        const first = json[0];
        const nomeKey = pickKey(first, NOME_KEYS);
        const motivoKey = pickKey(first, MOTIVO_KEYS);
        const telKey = pickKey(first, TEL_KEYS);
        if (!nomeKey || !motivoKey) {
          setParseError("Não encontrei as colunas obrigatórias. Use cabeçalhos como: nome, motivo (e opcionalmente telefone).");
          setParsed([]); return;
        }
        const rows: ParsedRow[] = json
          .map((r) => ({
            nome: String(r[nomeKey] ?? "").trim(),
            motivo: String(r[motivoKey] ?? "").trim(),
            telefone: telKey ? String(r[telKey] ?? "").trim() : undefined,
          }))
          .filter((r) => r.nome.length > 0);
        setParsed(rows);
      } catch (err: any) {
        setParseError(err?.message ?? "Erro ao ler XLSX");
        setParsed([]);
      }
    };
    reader.readAsArrayBuffer(f);
  }

  async function submit() {
    if (!parsed.length) return;
    setSubmitting(true);
    try {
      const res = await importRetencaoXlsxRows(parsed, true);
      toast.success(`Importados ${res?.inserted_count ?? 0} clientes • ${res?.skipped_count ?? 0} ignorados`);
      onImported?.();
      onOpenChange(false);
      setFile(null);
      setParsed([]);
    } catch (e: any) {
      toast.error(e?.message ?? "Falha ao importar");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl bg-slate-900 border-white/10 text-slate-100">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Upload className="h-5 w-5 text-k2-cyan" />
            Importar mailing de Retenção Final
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            Envie um arquivo XLSX com pelo menos duas colunas: <code>nome</code> e <code>motivo</code>. Opcionalmente <code>telefone</code>. Os demais dados serão buscados no IXC automaticamente.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <label className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-white/10 bg-slate-950/40 p-8 cursor-pointer hover:border-k2-cyan/50 transition">
            <FileSpreadsheet className="h-8 w-8 text-slate-400" />
            <span className="text-sm text-slate-300">
              {file ? file.name : "Clique para escolher um arquivo .xlsx"}
            </span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
            />
          </label>

          {parseError && (
            <div className="flex items-start gap-2 rounded-lg bg-red-500/10 border border-red-500/30 p-3 text-sm text-red-200">
              <AlertCircle className="h-4 w-4 mt-0.5" />
              <span>{parseError}</span>
            </div>
          )}

          {parsed.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                {parsed.length} linha(s) prontas para importação
              </div>
              <div className="max-h-64 overflow-auto rounded-lg border border-white/10">
                <table className="w-full text-sm">
                  <thead className="bg-slate-950/60 sticky top-0">
                    <tr className="text-left text-slate-400">
                      <th className="px-3 py-2">Nome</th>
                      <th className="px-3 py-2">Motivo</th>
                      <th className="px-3 py-2">Telefone</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.slice(0, 100).map((r, i) => (
                      <tr key={i} className="border-t border-white/5">
                        <td className="px-3 py-2 text-slate-200">{r.nome}</td>
                        <td className="px-3 py-2">
                          <Badge variant="outline" className="bg-slate-800 text-slate-300 border-white/10">
                            {r.motivo || "—"}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 text-slate-400">{r.telefone || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {parsed.length > 100 && (
                  <div className="px-3 py-2 text-xs text-slate-500">… + {parsed.length - 100} linhas</div>
                )}
              </div>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>Cancelar</Button>
          <Button
            onClick={submit}
            disabled={!parsed.length || submitting}
            className="bg-k2-cyan/20 border border-k2-cyan/40 text-k2-cyan hover:bg-k2-cyan/30"
          >
            {submitting ? "Importando…" : `Importar e disparar (${parsed.length})`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
