import { useState } from "react";
import * as XLSX from "xlsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Upload, FileSpreadsheet, AlertCircle, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { importRetencaoXlsxRows } from "@/hooks/useRetencaoFinal";

export interface ParsedRow {
  nome: string;
  motivo: string;
  ixc_id?: string;
  cpf?: string;
  contatos: string[];
}

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onImported?: () => void;
}

const NOME_KEYS = ["nome", "cliente", "name", "razao", "razão", "client_name"];
const MOTIVO_KEYS = ["motivo", "razao_cancelamento", "razão", "reason", "cancellation_reason"];
const ID_KEYS = ["id", "id_cliente", "idcliente", "ixc", "ixc_id", "codigo", "código"];
const CPF_KEYS = ["cpf", "cnpj", "cpf/cnpj", "cpf_cnpj", "cpfcnpj", "documento"];
// CONTATO 1, CONTATO 2, ... + variações
const TEL_KEYS_LEGACY = ["telefone", "whatsapp", "celular", "phone", "fone"];

function norm(k: string) {
  return k.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
}

function pickKey(row: Record<string, any>, candidates: string[]): string | undefined {
  for (const k of Object.keys(row)) {
    if (candidates.includes(norm(k))) return k;
  }
  return undefined;
}

function pickContatoKeys(row: Record<string, any>): string[] {
  // Detecta "contato 1", "contato 2", ... ordenados; fallback para chaves legadas
  const keys = Object.keys(row);
  const numbered: { idx: number; key: string }[] = [];
  for (const k of keys) {
    const m = norm(k).match(/^contato\s*(\d+)$/);
    if (m) numbered.push({ idx: Number(m[1]), key: k });
  }
  if (numbered.length) {
    return numbered.sort((a, b) => a.idx - b.idx).map((x) => x.key);
  }
  const legacy = pickKey(row, TEL_KEYS_LEGACY);
  return legacy ? [legacy] : [];
}

function digits(s?: string | null) {
  return (s || "").toString().replace(/\D/g, "");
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
        const idKey = pickKey(first, ID_KEYS);
        const cpfKey = pickKey(first, CPF_KEYS);
        const contatoKeys = pickContatoKeys(first);
        if (!nomeKey || !motivoKey) {
          setParseError("Não encontrei as colunas obrigatórias. Use cabeçalhos: ID, CPF/CNPJ, NOME, MOTIVO, CONTATO 1, CONTATO 2, CONTATO 3.");
          setParsed([]); return;
        }
        const rows: ParsedRow[] = json
          .map((r) => {
            const contatos = contatoKeys
              .map((k) => digits(r[k]))
              .filter((p) => p.length >= 10);
            return {
              nome: String(r[nomeKey] ?? "").trim(),
              motivo: String(r[motivoKey] ?? "").trim(),
              ixc_id: idKey ? digits(r[idKey]) || undefined : undefined,
              cpf: cpfKey ? digits(r[cpfKey]) || undefined : undefined,
              contatos,
            };
          })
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
      <DialogContent className="max-w-3xl bg-slate-900 border-white/10 text-slate-100">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Upload className="h-5 w-5 text-k2-cyan" />
            Importar mailing de Retenção Final
          </DialogTitle>
          <DialogDescription className="text-slate-400">
            Envie um XLSX com as colunas: <code>ID</code>, <code>CPF/CNPJ</code>, <code>NOME</code>, <code>MOTIVO</code>, <code>CONTATO 1</code>, <code>CONTATO 2</code>, <code>CONTATO 3</code>.
            O número de disparo será sempre o <strong>CONTATO 1</strong> (CONTATO 2/3 ficam como fallback). Demais dados são buscados no IXC pelo ID.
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
              <div className="max-h-72 overflow-auto rounded-lg border border-white/10">
                <table className="w-full text-sm">
                  <thead className="bg-slate-950/60 sticky top-0">
                    <tr className="text-left text-slate-400">
                      <th className="px-3 py-2">ID</th>
                      <th className="px-3 py-2">CPF/CNPJ</th>
                      <th className="px-3 py-2">Nome</th>
                      <th className="px-3 py-2">Motivo</th>
                      <th className="px-3 py-2">Contato 1</th>
                      <th className="px-3 py-2">Fallback</th>
                    </tr>
                  </thead>
                  <tbody>
                    {parsed.slice(0, 100).map((r, i) => (
                      <tr key={i} className="border-t border-white/5">
                        <td className="px-3 py-2 text-slate-300">{r.ixc_id || "—"}</td>
                        <td className="px-3 py-2 text-slate-400">{r.cpf || "—"}</td>
                        <td className="px-3 py-2 text-slate-200">{r.nome}</td>
                        <td className="px-3 py-2">
                          <Badge variant="outline" className="bg-slate-800 text-slate-300 border-white/10">
                            {r.motivo || "—"}
                          </Badge>
                        </td>
                        <td className="px-3 py-2 text-slate-200">{r.contatos[0] || "—"}</td>
                        <td className="px-3 py-2 text-slate-500 text-xs">{r.contatos.slice(1).join(" • ") || "—"}</td>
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
