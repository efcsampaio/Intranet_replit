import { useEffect, useRef, useState } from "react";
import { Send, Mic, MicOff, Sparkles, Download, FileText, Copy, X, Volume2, VolumeX } from "lucide-react";
import { useIaAnalytics, type AnalyticsResult } from "@/hooks/useIaAnalytics";
import AnalyticsChart from "./AnalyticsChart";
import {
  glassCardClass,
  primaryButtonClass,
  secondaryButtonClass,
  cardLabelClass,
  cardDescClass,
  sectionTitleClass,
} from "@/lib/theme";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import jsPDF from "jspdf";

const SUGGESTIONS = [
  "Cancelamentos dos últimos 30 dias",
  "Cancelamentos por motivo nos últimos 90 dias",
  "Cancelamentos por cidade este mês",
  "Lista os planos disponíveis",
  "Quantos cancelamentos esta semana",
];

function downloadXLSX(result: AnalyticsResult) {
  const ws = XLSX.utils.json_to_sheet(result.data);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Relatório");
  const slug = result.chart_config.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
  const date = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(wb, `k2-relatorio-${slug}-${date}.xlsx`);
}

function downloadPDF(result: AnalyticsResult) {
  const doc = new jsPDF();
  doc.setFontSize(16);
  doc.text("K2 Network — IA Analytics", 14, 18);
  doc.setFontSize(12);
  doc.text(result.chart_config.title, 14, 28);
  doc.setFontSize(9);
  doc.setTextColor(120);
  doc.text(result.chart_config.subtitle || "", 14, 35);
  doc.text(`Gerado em ${new Date().toLocaleString("pt-BR")}`, 14, 41);

  doc.setTextColor(0);
  doc.setFontSize(10);
  let y = 52;
  doc.text("Categoria", 14, y);
  doc.text("Valor", 160, y);
  y += 4;
  doc.line(14, y, 196, y);
  y += 6;
  result.data.slice(0, 40).forEach(r => {
    if (y > 280) { doc.addPage(); y = 20; }
    doc.text(String(r.label).slice(0, 60), 14, y);
    doc.text(String(r.value), 160, y);
    y += 6;
  });
  const slug = result.chart_config.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40);
  doc.save(`k2-relatorio-${slug}-${new Date().toISOString().slice(0, 10)}.pdf`);
}

function copyCSV(result: AnalyticsResult) {
  const headers = Object.keys(result.data[0] || { label: "", value: "" });
  const rows = result.data.map(r => headers.map(h => JSON.stringify(r[h] ?? "")).join(","));
  const csv = [headers.join(","), ...rows].join("\n");
  navigator.clipboard.writeText(csv).then(
    () => toast.success("Dados copiados (CSV)"),
    () => toast.error("Falha ao copiar"),
  );
}

export default function IaAnalyticsModule() {
  const ia = useIaAnalytics();
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { inputRef.current?.focus(); }, []);

  const onSubmit = () => ia.submitQuestion(ia.question);
  const onMicClick = () => (ia.isRecording ? ia.stopRecording() : ia.startRecording());

  return (
    <div className="crm-scope space-y-5">
      {/* Card Tefinho — padrão Histórico */}
      <div className={glassCardClass + " animate-fade-in"}>
        <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
          <div className="flex items-center gap-3">
            <div className={`relative h-9 w-9 rounded-xl bg-cyan-500/10 flex items-center justify-center ${ia.isSpeaking ? "ring-2 ring-cyan-400/50 animate-pulse" : ""}`}>
              <span className="text-base">🤖</span>
            </div>
            <div>
              <span className={sectionTitleClass}>Tefinho</span>
              <p className="text-[11px] text-slate-400">{ia.isSpeaking ? "Falando..." : "Seu analista de dados"}</p>
            </div>
          </div>
          <button
            onClick={() => (ia.isSpeaking ? ia.stopSpeaking() : ia.greet())}
            className={`px-3 py-1.5 text-xs rounded-lg transition-all ${
              ia.isSpeaking
                ? "bg-rose-500/20 text-rose-300 shadow-[0_0_10px_rgba(244,63,94,0.2)]"
                : "bg-cyan-500/20 text-cyan-300 shadow-[0_0_10px_rgba(34,211,238,0.2)] hover:bg-cyan-500/30"
            } flex items-center gap-1.5`}
            title="Falar com Tefinho"
          >
            {ia.isSpeaking ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            {ia.isSpeaking ? "Parar" : "E aí Tefinho, bora trabalhar?"}
          </button>
        </div>
        <p className={cardDescClass}>Use a caixa abaixo (ou o microfone) e peça relatórios em linguagem natural.</p>
      </div>

      {/* Card de pergunta */}
      <div className={glassCardClass + " animate-fade-in"}>
        <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
          <span className={cardLabelClass}>Pergunta</span>
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/10">
            <Sparkles className="h-4 w-4 text-cyan-400" />
          </div>
        </div>

        <div className="flex items-start gap-3">
          <textarea
            ref={inputRef}
            value={ia.question}
            onChange={e => ia.setQuestion(e.target.value)}
            onKeyDown={e => {
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); onSubmit(); }
            }}
            placeholder="Pergunte qualquer coisa sobre os dados da K2..."
            rows={2}
            disabled={ia.isLoading}
            className="flex-1 resize-none rounded-lg bg-slate-900/60 border border-white/10 px-3 py-2 text-sm text-slate-200 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-cyan-400 transition-shadow"
          />
          <div className="flex flex-col gap-2 shrink-0">
            <button
              onClick={onMicClick}
              disabled={ia.isLoading && !ia.isRecording}
              className={`h-10 w-10 rounded-lg border flex items-center justify-center transition ${
                ia.isRecording
                  ? "bg-rose-500/20 border-rose-400/50 text-rose-300 animate-pulse"
                  : "bg-white/5 border-white/10 text-slate-300 hover:text-cyan-300 hover:border-cyan-400/40"
              }`}
              title={ia.isRecording ? "Parar gravação" : "Falar"}
            >
              {ia.isRecording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            <button
              onClick={onSubmit}
              disabled={ia.isLoading || !ia.question.trim()}
              className={`h-10 w-10 rounded-lg ${primaryButtonClass} !p-0 flex items-center justify-center`}
              title="Enviar"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Chips de sugestões — padrão presets do Histórico */}
        <div className="mt-3 flex flex-wrap gap-2">
          {SUGGESTIONS.map(s => (
            <button
              key={s}
              onClick={() => ia.submitQuestion(s)}
              disabled={ia.isLoading}
              className="px-3 py-1.5 text-xs rounded-lg transition-all text-slate-400 hover:text-slate-200 hover:bg-white/5 disabled:opacity-50"
            >
              {s}
            </button>
          ))}
        </div>

        {ia.history.length > 0 && (
          <div className="mt-3 pt-3 border-t border-white/10 flex flex-wrap items-center gap-2">
            <span className="text-[10px] uppercase tracking-[0.14em] text-slate-500">Recentes</span>
            {ia.history.map(q => (
              <button
                key={q}
                onClick={() => ia.submitQuestion(q)}
                disabled={ia.isLoading}
                className="px-3 py-1.5 text-xs rounded-lg transition-all text-slate-400 hover:text-cyan-300 hover:bg-cyan-500/10 disabled:opacity-50 max-w-[260px] truncate"
              >
                {q}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ZONA B — resultado */}
      {ia.isLoading && <ResultSkeleton />}

      {!ia.isLoading && ia.error && (
        <div className={`${glassCardClass} border-rose-400/30 animate-fade-in`}>
          <span className={cardLabelClass}>Erro</span>
          <p className="text-rose-300 text-sm mt-2">⚠️ {ia.error}</p>
        </div>
      )}

      {!ia.isLoading && ia.result && (
        <div className={glassCardClass + " animate-fade-in"}>
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <span className={cardLabelClass}>Relatório</span>
              <h2 className={sectionTitleClass + " mt-1 text-base md:text-lg"}>{ia.result.chart_config.title}</h2>
              {ia.result.chart_config.subtitle && (
                <p className={cardDescClass}>{ia.result.chart_config.subtitle}</p>
              )}
            </div>
            <button onClick={ia.clearResult} className="text-slate-500 hover:text-slate-200 transition" title="Fechar">
              <X className="h-4 w-4" />
            </button>
          </div>

          <AnalyticsChart config={ia.result.chart_config} data={ia.result.data} />

          <div className="mt-5 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
            <p className={cardDescClass}>
              Dados do IXC · {ia.result.raw_count} registros · atualizado agora
            </p>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => downloadXLSX(ia.result!)} className={`${secondaryButtonClass} flex items-center gap-1.5 !py-1.5 !text-xs`}>
                <Download className="h-3.5 w-3.5" /> Excel
              </button>
              <button onClick={() => downloadPDF(ia.result!)} className={`${secondaryButtonClass} flex items-center gap-1.5 !py-1.5 !text-xs`}>
                <FileText className="h-3.5 w-3.5" /> PDF
              </button>
              <button onClick={() => copyCSV(ia.result!)} className={`${secondaryButtonClass} flex items-center gap-1.5 !py-1.5 !text-xs`}>
                <Copy className="h-3.5 w-3.5" /> Copiar
              </button>
              <button
                onClick={() => {
                  if (ia.isSpeaking) { ia.stopSpeaking(); return; }
                  const r = ia.result!;
                  const top = r.data.slice(0, 3).map(d => `${d.label}: ${d.value}`).join("; ");
                  const msg = `${r.chart_config.title}. ${r.chart_config.subtitle || ""}. Total de ${r.total}. Destaques: ${top}.`;
                  ia.speak(msg);
                }}
                className={`px-3 py-1.5 text-xs rounded-lg flex items-center gap-1.5 transition-all ${
                  ia.isSpeaking
                    ? "bg-rose-500/20 text-rose-300 shadow-[0_0_10px_rgba(244,63,94,0.2)]"
                    : "bg-cyan-500/20 text-cyan-300 shadow-[0_0_10px_rgba(34,211,238,0.2)] hover:bg-cyan-500/30"
                }`}
              >
                {ia.isSpeaking ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                {ia.isSpeaking ? "Parar" : "Ouvir Tefinho"}
              </button>
            </div>
          </div>
        </div>
      )}

      {!ia.isLoading && !ia.result && !ia.error && (
        <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.02] p-10 text-center animate-fade-in">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-cyan-500/10 mx-auto mb-3">
            <Sparkles className="h-5 w-5 text-cyan-400" />
          </div>
          <p className={sectionTitleClass}>Nenhum relatório ainda</p>
          <p className={cardDescClass + " max-w-sm mx-auto"}>
            Pergunte algo na caixa acima ou clique em uma sugestão para gerar seu primeiro relatório.
          </p>
        </div>
      )}
    </div>
  );
}

function ResultSkeleton() {
  return (
    <div className={`${glassCardClass} skeleton-shimmer animate-pulse`}>
      <div className="h-5 w-1/3 bg-slate-800/80 rounded mb-2" />
      <div className="h-3 w-1/2 bg-slate-800/60 rounded mb-6" />
      <div className="h-[320px] bg-slate-800/40 rounded-xl" />
    </div>
  );
}
