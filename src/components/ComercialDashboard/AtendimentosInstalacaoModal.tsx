import { useState, useMemo, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import * as XLSX from "xlsx";
import type { IxcAtendimento } from "@/hooks/useComercialDashboard";

interface AtendimentosInstalacaoModalProps {
  isOpen: boolean;
  onClose: () => void;
  atendimentos: IxcAtendimento[];
  startDate: string;
  endDate: string;
}

const PAGE_SIZE = 20;

const STATUS_LABEL: Record<string, string> = {
  A: "Pendente",
  AN: "Em análise",
  AS: "Assumido",
  EN: "Encaminhado",
  EX: "Em execução",
  AG: "Agendado",
  RAG: "Reagendado",
  S: "Solucionado",
  F: "Finalizado",
  C: "Cancelado",
};

function getDataAbertura(a: IxcAtendimento): string {
  const rec = a as unknown as Record<string, string | undefined>;
  return (a.data_abertura || rec.criado_em || rec.data_criacao || "").substring(0, 10);
}

function getDataPeriodo(a: IxcAtendimento): string {
  const rec = a as unknown as Record<string, string | undefined>;
  return (rec.data_reservada || rec.data_ativacao || a.data_abertura || rec.criado_em || rec.data_criacao || "").substring(0, 10);
}

function isInstalacaoExecutada(a: IxcAtendimento): boolean {
  const rec = a as unknown as Record<string, unknown>;
  const status = normalizar(String(rec.novo_status ?? a.status ?? a.assunto ?? ""));
  return status.includes("instalada") || status.includes("executada") || status.includes("finalizada") || status === "s" || status === "f";
}

function formatarData(data: string): string {
  if (!data) return "—";
  const [ano, mes, dia] = data.split("-");
  if (!ano || !mes || !dia) return data;
  return `${dia}/${mes}/${ano}`;
}

function normalizar(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export default function AtendimentosInstalacaoModal({
  isOpen,
  onClose,
  atendimentos,
  startDate,
  endDate,
}: AtendimentosInstalacaoModalProps) {
  const [pagina, setPagina] = useState(1);
  const [busca, setBusca] = useState("");

  useEffect(() => {
    if (isOpen) {
      setPagina(1);
      setBusca("");
    }
  }, [isOpen]);

  const atendimentosNoPeriodo = useMemo(() => {
    const mesReferencia = startDate.substring(0, 7);
    return atendimentos.filter((a) => {
      const data = getDataPeriodo(a);
      return data >= startDate && data <= endDate && data.startsWith(mesReferencia);
    });
  }, [atendimentos, startDate, endDate]);

  const resumoPeriodo = useMemo(() => {
    const executadas = atendimentosNoPeriodo.filter(isInstalacaoExecutada).length;
    return {
      executadas,
      aguardando: Math.max(0, atendimentosNoPeriodo.length - executadas),
    };
  }, [atendimentosNoPeriodo]);

  const atendimentosFiltrados = useMemo(() => {
    if (!busca.trim()) return atendimentosNoPeriodo;
    const termo = normalizar(busca);
    return atendimentosNoPeriodo.filter((a) => {
      const rec = a as unknown as Record<string, unknown>;
      const texto = normalizar(
        [
          String(a.id ?? ""),
          rec.cliente_nome,
          rec.cliente,
          rec.razao,
          a.assunto,
          a.descricao_assunto,
          a.status,
          rec.protocolo,
          rec.id_cliente,
        ]
          .map((v) => String(v ?? ""))
          .join(" ")
      );
      return texto.includes(termo);
    });
  }, [atendimentosNoPeriodo, busca]);

  const totalPaginas = Math.max(1, Math.ceil(atendimentosFiltrados.length / PAGE_SIZE));
  const paginaAtual = Math.min(pagina, totalPaginas);

  const atendimentosPagina = useMemo(() => {
    const inicio = (paginaAtual - 1) * PAGE_SIZE;
    return atendimentosFiltrados.slice(inicio, inicio + PAGE_SIZE);
  }, [atendimentosFiltrados, paginaAtual]);

  const handleExportExcel = () => {
    const linhas = atendimentosFiltrados.map((a) => {
      const rec = a as unknown as Record<string, unknown>;
      const status = String(a.status ?? "");
      return {
        ID: String(a.id ?? ""),
        Cliente: String(rec.cliente_nome ?? rec.cliente ?? rec.razao ?? ""),
        Assunto: a.assunto || a.descricao_assunto || "",
        Status: STATUS_LABEL[status] ?? status,
        "Status (cód)": status,
        Setor: a.setor ?? "",
        Abertura: formatarData(getDataAbertura(a)),
        Protocolo: String(rec.protocolo ?? ""),
        "ID Cliente": String(rec.id_cliente ?? ""),
        Origem: a.origem ?? a.origem_os_aberta ?? "",
        Prioridade: a.prioridade ?? "",
      };
    });
    const ws = XLSX.utils.json_to_sheet(linhas);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Atendimentos");
    const nome = `atendimentos-instalacao_${startDate}_a_${endDate}.xlsx`;
    XLSX.writeFile(wb, nome);
  };

  return (
    <Dialog open={isOpen} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-6xl bg-slate-900 border-white/10 text-slate-100 max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <div className="flex items-start justify-between gap-4 pr-8">
            <div>
              <DialogTitle className="text-slate-50">Atendimentos de Instalação</DialogTitle>
              <DialogDescription className="text-slate-400">
                Período: {formatarData(startDate)} a {formatarData(endDate)} ·{" "}
                <span className="text-emerald-400 font-medium">
                  {atendimentosFiltrados.length} atendimento{atendimentosFiltrados.length !== 1 ? "s" : ""}
                </span>
              </DialogDescription>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={handleExportExcel}
              disabled={atendimentosFiltrados.length === 0}
              className="bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/30"
            >
              <Download className="h-4 w-4" /> Exportar Excel
            </Button>
          </div>
        </DialogHeader>

        <div className="grid gap-3 py-2 sm:grid-cols-3">
          <div className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
            <p className="text-[11px] uppercase tracking-wide text-slate-400">Total no período</p>
            <p className="mt-1 text-2xl font-semibold text-slate-100">{atendimentosNoPeriodo.length}</p>
          </div>
          <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-3">
            <p className="text-[11px] uppercase tracking-wide text-emerald-300/80">Já executadas</p>
            <p className="mt-1 text-2xl font-semibold text-emerald-300">{resumoPeriodo.executadas}</p>
          </div>
          <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 p-3">
            <p className="text-[11px] uppercase tracking-wide text-amber-300/80">Aguardando</p>
            <p className="mt-1 text-2xl font-semibold text-amber-300">{resumoPeriodo.aguardando}</p>
          </div>
        </div>

        <div className="py-2">
          <Input
            type="text"
            placeholder="Buscar por ID, cliente, assunto, status, protocolo..."
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setPagina(1);
            }}
            className="bg-slate-800 border-slate-700 text-slate-100 placeholder:text-slate-500"
          />
        </div>

        <div className="flex-1 overflow-auto rounded-lg border border-white/10">
          <Table>
            <TableHeader className="bg-slate-800/80 sticky top-0">
              <TableRow className="border-white/10 hover:bg-transparent">
                <TableHead className="text-slate-300">ID</TableHead>
                <TableHead className="text-slate-300">Cliente</TableHead>
                <TableHead className="text-slate-300">Assunto</TableHead>
                <TableHead className="text-slate-300">Status</TableHead>
                <TableHead className="text-slate-300">Setor</TableHead>
                <TableHead className="text-slate-300">Reservada</TableHead>
                <TableHead className="text-slate-300">Abertura</TableHead>
                <TableHead className="text-slate-300">Protocolo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {atendimentosPagina.length === 0 ? (
                <TableRow className="border-white/10 hover:bg-transparent">
                  <TableCell colSpan={8} className="text-center text-slate-400 py-8">
                    Nenhum atendimento encontrado.
                  </TableCell>
                </TableRow>
              ) : (
                atendimentosPagina.map((a) => {
                  const rec = a as unknown as Record<string, unknown>;
                  const status = String(a.status ?? "");
                  const statusLabel = STATUS_LABEL[status] ?? status ?? "—";
                  return (
                    <TableRow key={String(a.id)} className="border-white/10 hover:bg-white/5">
                      <TableCell className="font-mono text-xs text-slate-300">{String(a.id)}</TableCell>
                      <TableCell className="text-slate-200">
                        {String(rec.cliente_nome ?? rec.cliente ?? rec.razao ?? "—")}
                      </TableCell>
                      <TableCell className="text-slate-200">
                        {a.assunto || a.descricao_assunto || "—"}
                      </TableCell>
                      <TableCell>
                        <span className="inline-flex items-center rounded-full bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                          {statusLabel}
                        </span>
                      </TableCell>
                      <TableCell className="text-slate-300">{a.setor || "—"}</TableCell>
                      <TableCell className="text-slate-300">{formatarData(getDataPeriodo(a))}</TableCell>
                      <TableCell className="text-slate-300">{formatarData(getDataAbertura(a))}</TableCell>
                      <TableCell className="font-mono text-xs text-slate-400">
                        {String(rec.protocolo ?? "—")}
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-white/10">
          <p className="text-xs text-slate-400">
            {atendimentosFiltrados.length === 0
              ? "Nenhum registro"
              : `Exibindo ${(paginaAtual - 1) * PAGE_SIZE + 1}–${Math.min(
                  paginaAtual * PAGE_SIZE,
                  atendimentosFiltrados.length,
                )} de ${atendimentosFiltrados.length}`}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPagina((p) => Math.max(1, p - 1))}
              disabled={paginaAtual === 1}
              className="bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700"
            >
              <ChevronLeft className="h-4 w-4" /> Anterior
            </Button>
            <span className="text-xs text-slate-400 min-w-[100px] text-center">
              Página {paginaAtual} de {totalPaginas}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPagina((p) => Math.min(totalPaginas, p + 1))}
              disabled={paginaAtual >= totalPaginas}
              className="bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700"
            >
              Próxima <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
