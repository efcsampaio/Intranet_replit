import { useEffect, useRef, useState } from "react";
import { Send, Mic, MicOff, Sparkles, Download, FileText, Copy, X, Volume2, VolumeX } from "lucide-react";
import { useIaAnalytics, type AnalyticsResult } from "@/hooks/useIaAnalytics";
import AnalyticsChart from "./AnalyticsChart";
import { glassCardClass, primaryButtonClass, secondaryButtonClass } from "@/lib/theme";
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
    <div className="crm-scope space-y-6">
      {/* Header Tefinho */}
      <div className="flex items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-3">
          <div className={`relative h-10 w-10 rounded-full bg-gradient-to-br from-k2-cyan/30 to-k2-violet/20 border border-k2-cyan/40 flex items-center justify-center ${ia.isSpeaking ? "animate-pulse ring-2 ring-k2-cyan/50" : ""}`}>
            <span className="text-lg">🤖</span>
          </div>
          <div>
            <div className="text-sm font-semibold text-slate-100">Tefinho</div>
            <div className="text-[11px] text-slate-400">{ia.isSpeaking ? "Falando..." : "Seu analista de dados"}</div>
          </div>
        </div>
        <button
          onClick={() => (ia.isSpeaking ? ia.stopSpeaking() : ia.greet())}
          className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs border transition ${
            ia.isSpeaking
              ? "bg-rose-500/15 border-rose-400/40 text-rose-200 hover:bg-rose-500/25"
              : "bg-k2-cyan/10 border-k2-cyan/30 text-k2-cyan hover:bg-k2-cyan/20"
          }`}
          title="Falar com Tefinho">
          {ia.isSpeaking ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          {ia.isSpeaking ? "Parar" : "E aí Tefinho, bora trabalhar?"}
        </button>
      </div>

      {/* ZONA A — entrada */}
      <div className={glassCardClass}>
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-k2-cyan/20 to-k2-blue-accent/10 border border-k2-cyan/30">
            <Sparkles className="h-5 w-5 text-k2-cyan" />
          </div>
          <div className="flex-1">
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
              className="w-full resize-none bg-transparent text-base md:text-lg text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            <div className="mt-3 flex flex-wrap gap-2">
              {SUGGESTIONS.map(s => (
                <button key={s} onClick={() => ia.submitQuestion(s)} disabled={ia.isLoading}
                  className="px-3 py-1.5 rounded-full text-xs bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-k2-cyan transition disabled:opacity-50">
                  {s}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <button onClick={onMicClick} disabled={ia.isLoading && !ia.isRecording}
              className={`h-11 w-11 rounded-xl border flex items-center justify-center transition ${
                ia.isRecording
                  ? "bg-rose-500/20 border-rose-400/50 text-rose-300 animate-pulse"
                  : "bg-white/5 border-white/10 text-slate-300 hover:text-k2-cyan hover:border-k2-cyan/40"
              }`}
              title={ia.isRecording ? "Parar gravação" : "Falar"}>
              {ia.isRecording ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>
            <button onClick={onSubmit} disabled={ia.isLoading || !ia.question.trim()}
              className={`h-11 w-11 rounded-xl ${primaryButtonClass} !p-0 flex items-center justify-center`}
              title="Enviar">
              <Send className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Histórico */}
      {ia.history.length > 0 && (
        <div className="flex flex-wrap gap-2 px-1">
          <span className="text-xs text-slate-500 self-center">Recentes:</span>
          {ia.history.map(q => (
            <button key={q} onClick={() => ia.submitQuestion(q)} disabled={ia.isLoading}
              className="px-3 py-1 rounded-full text-xs bg-white/5 hover:bg-k2-cyan/10 border border-white/10 hover:border-k2-cyan/40 text-slate-400 hover:text-k2-cyan transition disabled:opacity-50 max-w-[260px] truncate">
              {q}
            </button>
          ))}
        </div>
      )}

      {/* ZONA B — resultado */}
      {ia.isLoading && <ResultSkeleton />}

      {!ia.isLoading && ia.error && (
        <div className={`${glassCardClass} border-rose-400/30`}>
          <div className="text-rose-300 text-sm">⚠️ {ia.error}</div>
        </div>
      )}

      {!ia.isLoading && ia.result && (
        <div className={glassCardClass}>
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h2 className="text-lg md:text-xl font-semibold text-slate-100">{ia.result.chart_config.title}</h2>
              {ia.result.chart_config.subtitle && (
                <p className="text-xs text-slate-400 mt-1">{ia.result.chart_config.subtitle}</p>
              )}
            </div>
            <button onClick={ia.clearResult} className="text-slate-500 hover:text-slate-200" title="Fechar">
              <X className="h-4 w-4" />
            </button>
          </div>

          <AnalyticsChart config={ia.result.chart_config} data={ia.result.data} />

          <div className="mt-5 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
            <div className="text-[11px] text-slate-500">
              Dados do IXC · {ia.result.raw_count} registros · atualizado agora
            </div>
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
                className={`${secondaryButtonClass} flex items-center gap-1.5 !py-1.5 !text-xs ${ia.isSpeaking ? "!text-rose-300" : "!text-k2-cyan"}`}>
                {ia.isSpeaking ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                {ia.isSpeaking ? "Parar" : "Ouvir Tefinho"}
              </button>
            </div>
          </div>
        </div>
      )}

      {!ia.isLoading && !ia.result && !ia.error && (
        <div className={`${glassCardClass} text-center py-12`}>
          <Sparkles className="h-10 w-10 text-k2-cyan/50 mx-auto mb-3" />
          <p className="text-slate-400 text-sm">Pergunte algo ou clique em uma sugestão acima.</p>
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
