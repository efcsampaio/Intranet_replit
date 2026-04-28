import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarDays } from "lucide-react";
import ModalCloseButton from "@/components/ModalCloseButton";
import type { IxcAtendimento } from "@/hooks/useComercialDashboard";
import { tooltipStyle } from "@/lib/theme";

interface AgendamentosAguardandoModalProps {
  isOpen: boolean;
  onClose: () => void;
  atendimentos: IxcAtendimento[];
}

const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });

const fmtBr = (iso: string) => {
  const [y, m, d] = iso.substring(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : iso;
};

const getDataReservada = (item: IxcAtendimento) => {
  const rec = item as Record<string, unknown>;
  const raw = rec.data_reservada ?? rec.data_agenda ?? rec.data_agendamento ?? rec.criado_em;
  const data = String(raw ?? "").substring(0, 10);
  return data && data !== "0000-00-00" ? data : "";
};

const isAguardando = (item: IxcAtendimento) => {
  const rec = item as Record<string, unknown>;
  const normalizar = (value: unknown) => String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  const statusOriginal = [
    rec.os_status_original,
    rec.os_status_os_original,
    rec.os_status_cod_original,
    rec.os_situacao_original,
    rec.os_novo_status_original,
  ].map(normalizar).join(" ");
  const statusExibicao = normalizar(rec.novo_status ?? rec.status ?? rec.assunto);
  const finalizada = /\b(f|s|osf|osfi)\b/.test(statusOriginal) || statusOriginal.includes("finaliz") || statusOriginal.includes("solucionad") || statusOriginal.includes("encerrad");
  return statusExibicao.includes("aguardando") && !finalizada;
};

export default function AgendamentosAguardandoModal({ isOpen, onClose, atendimentos }: AgendamentosAguardandoModalProps) {
  const { porDia, total, inicio, fim } = useMemo(() => {
    const hoje = todayIso();
    const [ano, mes] = hoje.split("-");
    const ultimoDia = String(new Date(Number(ano), Number(mes), 0).getDate()).padStart(2, "0");
    const ultimoDiaMes = `${ano}-${mes}-${ultimoDia}`;
    const mapa = new Map<string, number>();

    for (let d = new Date(`${hoje}T00:00:00`); d <= new Date(`${ultimoDiaMes}T00:00:00`); d.setDate(d.getDate() + 1)) {
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      mapa.set(iso, 0);
    }

    for (const item of atendimentos) {
      if (!isAguardando(item)) continue;
      const data = getDataReservada(item);
      if (!data || data < hoje || data > ultimoDiaMes) continue;
      mapa.set(data, (mapa.get(data) ?? 0) + 1);
    }

    const lista = Array.from(mapa.entries()).map(([iso, qtd]) => {
      const [, m, d] = iso.split("-");
      return { iso, dia: `${d}/${m}`, qtd };
    });

    return {
      porDia: lista,
      total: lista.reduce((sum, item) => sum + item.qtd, 0),
      inicio: hoje,
      fim: ultimoDiaMes,
    };
  }, [atendimentos]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-md animate-fade-in" onClick={onClose}>
      <div className="w-full max-w-5xl max-h-[88vh] overflow-y-auto rounded-2xl bg-slate-900/95 border border-white/10 p-6 shadow-2xl mx-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h3 className="text-lg font-semibold text-slate-100">Agendamentos aguardando — dia a dia</h3>
            <p className="text-sm text-slate-400 mt-1">
              De {fmtBr(inicio)} a {fmtBr(fim)} · {total} agendamento{total !== 1 ? "s" : ""}
            </p>
          </div>
          <ModalCloseButton onClick={onClose} />
        </div>

        <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-4 mb-5 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/20">
            <CalendarDays className="h-5 w-5 text-amber-300" />
          </div>
          <div>
            <p className="text-[11px] uppercase tracking-[0.12em] text-amber-300/80">Total aguardando</p>
            <p className="text-3xl font-semibold text-amber-300">{total}</p>
          </div>
        </div>

        <div className="rounded-xl bg-slate-800/50 border border-white/5 p-4">
          <ResponsiveContainer width="100%" height={360}>
            <BarChart data={porDia} margin={{ left: 4, right: 16, top: 18, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
              <XAxis dataKey="dia" tick={{ fill: "#94a3b8", fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fill: "#94a3b8", fontSize: 11 }} />
              <Tooltip {...tooltipStyle} labelFormatter={(_, payload) => fmtBr(String(payload?.[0]?.payload?.iso ?? ""))} />
              <Bar dataKey="qtd" name="Agendamentos" fill="#f59e0b" radius={[6, 6, 0, 0]}>
                <LabelList dataKey="qtd" position="top" fill="#e2e8f0" fontSize={11} fontWeight={600} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}