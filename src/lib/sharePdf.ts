import jsPDF from "jspdf";
import logoK2 from "@/assets/logo-k2-dark.png";

export interface KpiRow {
  label: string;
  value: string;
}

export interface MetaSummary {
  metaValor: number;
  realizado: number;
  percentual: number;
  unidade?: string;
  /** Rótulo opcional para a barra principal */
  label?: string;
}

export interface ExtraProgressExtraLine {
  label: string;
  value: string;
  /** Cor do valor em RGB. Default: cinza escuro */
  color?: [number, number, number];
}

export interface ExtraProgress {
  label: string;
  realizado: number;
  metaValor: number;
  percentual: number;
  unidade?: string;
  /** Linhas adicionais exibidas logo abaixo da barra (ex: Total, Ticket Médio) */
  extraLines?: ExtraProgressExtraLine[];
  /** Linhas em destaque exibidas ACIMA da barra, em cards sutis */
  highlightLines?: ExtraProgressExtraLine[];
}

export interface HighlightCard {
  label: string;
  value: string;
  color?: [number, number, number];
}

export interface ChartDataItem {
  label: string;
  value: number;
  /** Quando informado, renderiza barra empilhada (apenas orientation="vertical").
   *  A soma dos segments deve corresponder ao valor representado no eixo. */
  segments?: Array<{ value: number; color: [number, number, number] }>;
}

export interface ChartBlock {
  title: string;
  data: ChartDataItem[];
  /** Cor da barra em RGB. Default: laranja K2 */
  color?: [number, number, number];
  /** Força quebra de página antes deste gráfico */
  pageBreakBefore?: boolean;
  /** "horizontal" (default) ou "vertical" (barras verticais p/ séries temporais) */
  orientation?: "horizontal" | "vertical";
  /** Limite máximo de itens exibidos. Default: 8 (horizontal) / 31 (vertical) */
  maxItems?: number;
  /** Linha de subtítulo opcional (ex: "Média: 2,3/dia") */
  subtitle?: string;
  /** Itens da legenda exibidos abaixo do título (apenas vertical) */
  legend?: Array<{ label: string; color: [number, number, number] }>;
}

interface BuildKpiPdfParams {
  title?: string;
  subtitle?: string;
  /** "yyyy-mm-dd a yyyy-mm-dd" ou já formatado */
  periodo?: string;
  meta?: MetaSummary;
  /** Barras de progresso adicionais (ex: Instaladas + Aguardando) */
  extraProgress?: ExtraProgress[];
  /** Linhas da tabela de KPIs */
  rows: KpiRow[];
  /** Cards de destaque exibidos logo após a tabela de KPIs */
  highlightCards?: HighlightCard[];
  /** Gráficos de barras horizontais (renderizados após as barras de progresso) */
  charts?: ChartBlock[];
  /** Texto opcional discreto no fim (ex: "Este relatório foi compartilhado via WhatsApp.") */
  shareNote?: string;
}

/* ---------- helpers ---------- */

async function loadImage(url: string): Promise<{ dataUrl: string; w: number; h: number } | null> {
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    const dataUrl: string = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onloadend = () => resolve(r.result as string);
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
    const dims = await new Promise<{ w: number; h: number }>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
      img.onerror = reject;
      img.src = dataUrl;
    });
    return { dataUrl, w: dims.w, h: dims.h };
  } catch {
    return null;
  }
}

function formatDateBR(iso: string): string {
  if (/^\d{4}-\d{2}-\d{2}/.test(iso)) {
    const [y, m, d] = iso.substring(0, 10).split("-");
    return `${d}/${m}/${y}`;
  }
  return iso;
}

function formatPeriodo(periodo?: string): string | undefined {
  if (!periodo) return undefined;
  const parts = periodo.split(/\s+a\s+/);
  if (parts.length === 2) return `${formatDateBR(parts[0])} a ${formatDateBR(parts[1])}`;
  return periodo;
}

function formatNowBR(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/* ---------- PDF builder ---------- */

export async function buildKpiPdf({
  title = "Painel Comercial – KPIs",
  subtitle = "Resultados consolidados",
  periodo,
  meta,
  extraProgress,
  rows,
  highlightCards,
  charts,
  shareNote,
}: BuildKpiPdfParams): Promise<Blob> {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  // White background
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageWidth, pageHeight, "F");

  const marginX = 48;
  let y = 48;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 60) {
      doc.addPage();
      doc.setFillColor(255, 255, 255);
      doc.rect(0, 0, pageWidth, pageHeight, "F");
      y = 48;
    }
  };

  const drawFooter = () => {
    const pageCount = doc.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      doc.setDrawColor(229, 231, 235);
      doc.setLineWidth(0.5);
      doc.line(marginX, pageHeight - 40, pageWidth - marginX, pageHeight - 40);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(156, 163, 175);
      doc.text("K2 Network – Painel Comercial", marginX, pageHeight - 24);
      doc.text(`Página ${i}/${pageCount}`, pageWidth - marginX - 50, pageHeight - 24);
    }
  };

  /* ---------- HEADER ---------- */
  const logo = await loadImage(logoK2);
  const logoMaxW = 90;
  let logoH = 0;
  let logoW = 0;
  if (logo) {
    const ratio = logo.h / logo.w;
    logoW = logoMaxW;
    logoH = logoMaxW * ratio;
    try {
      doc.addImage(logo.dataUrl, "PNG", marginX, y, logoW, logoH, undefined, "FAST");
    } catch {
      /* ignore */
    }
  }

  const textX = marginX + (logo ? logoW + 18 : 0);
  let textY = y + 14;

  // Title
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(17, 24, 39); // gray-900
  doc.text(title, textX, textY);
  textY += 16;

  // Subtitle
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10.5);
  doc.setTextColor(107, 114, 128); // gray-500
  doc.text(subtitle, textX, textY);
  textY += 14;

  // Período
  const periodoFmt = formatPeriodo(periodo);
  doc.setFontSize(9.5);
  doc.setTextColor(75, 85, 99); // gray-600
  if (periodoFmt) {
    doc.text(`Período: ${periodoFmt}`, textX, textY);
    textY += 12;
  }
  // Gerado em
  doc.text(`Gerado em: ${formatNowBR()}`, textX, textY);
  textY += 12;

  y = Math.max(y + logoH, textY) + 18;

  // Thin separator
  doc.setDrawColor(229, 231, 235); // gray-200
  doc.setLineWidth(0.5);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 22;

  /* ---------- KPI TABLE ---------- */
  const tableX = marginX;
  const tableW = pageWidth - marginX * 2;
  const colLabelW = tableW * 0.62;
  const rowH = 30;

  // Header row
  doc.setFillColor(243, 244, 246); // gray-100
  doc.rect(tableX, y, tableW, rowH, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(55, 65, 81); // gray-700
  doc.text("Indicador", tableX + 14, y + rowH / 2 + 3.5);
  doc.text("Valor", tableX + colLabelW + 14, y + rowH / 2 + 3.5);
  y += rowH;

  // Body rows (zebra)
  rows.forEach((row, i) => {
    if (i % 2 === 1) {
      doc.setFillColor(249, 250, 251); // gray-50
      doc.rect(tableX, y, tableW, rowH, "F");
    }
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10.5);
    doc.setTextColor(31, 41, 55); // gray-800
    doc.text(row.label, tableX + 14, y + rowH / 2 + 3.5);

    doc.setFont("helvetica", "bold");
    doc.text(row.value, tableX + colLabelW + 14, y + rowH / 2 + 3.5);
    y += rowH;
  });

  // Bottom border
  doc.setDrawColor(229, 231, 235);
  doc.setLineWidth(0.5);
  doc.line(tableX, y, tableX + tableW, y);

  y += 22;

  /* ---------- HIGHLIGHT CARDS (após a tabela KPIs) ---------- */
  if (highlightCards && highlightCards.length > 0) {
    const totalW = pageWidth - marginX * 2;
    const gap = 10;
    const n = highlightCards.length;
    const cardW = (totalW - gap * (n - 1)) / n;
    const cardH = 38;

    ensureSpace(cardH + 16);

    highlightCards.forEach((hl, idx) => {
      const cx = marginX + idx * (cardW + gap);
      doc.setFillColor(249, 250, 251);
      doc.roundedRect(cx, y, cardW, cardH, 4, 4, "F");
      const c = hl.color ?? [31, 41, 55];
      doc.setFillColor(c[0], c[1], c[2]);
      doc.roundedRect(cx, y, 3, cardH, 1.5, 1.5, "F");
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(107, 114, 128);
      doc.text(hl.label.toUpperCase(), cx + 10, y + 14);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.setTextColor(c[0], c[1], c[2]);
      doc.text(hl.value, cx + 10, y + 30);
    });

    y += cardH + 20;
  }

  /* ---------- META PROGRESS BAR ---------- */
  if (meta) {
    const pct = Math.max(0, Math.min(100, meta.percentual));
    const labelText = `${pct.toFixed(1).replace(".", ",")}% da meta de ${meta.unidade ?? "instalações"}`;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(75, 85, 99);
    doc.text(meta.label ?? "Progresso da meta (Instalações no período)", marginX, y);

    doc.setFont("helvetica", "bold");
    doc.setTextColor(31, 41, 55);
    const labelW = doc.getTextWidth(labelText);
    doc.text(labelText, pageWidth - marginX - labelW, y);

    y += 8;

    const barX = marginX;
    const barW = pageWidth - marginX * 2;
    const barH = 6;

    // Track
    doc.setFillColor(229, 231, 235);
    doc.roundedRect(barX, y, barW, barH, 3, 3, "F");
    // Fill (K2 green)
    const fillW = (pct / 100) * barW;
    if (fillW > 0) {
      doc.setFillColor(34, 197, 94);
      doc.roundedRect(barX, y, fillW, barH, 3, 3, "F");
    }

    y += barH + 22;
  }

  /* ---------- EXTRA PROGRESS BARS ---------- */
  if (extraProgress && extraProgress.length > 0) {
    extraProgress.forEach((ep) => {
      const pct = Math.max(0, Math.min(100, ep.percentual));
      const labelText = `${ep.realizado}/${ep.metaValor}${
        ep.unidade ? " " + ep.unidade : ""
      } · ${pct.toFixed(1).replace(".", ",")}%`;

      // (highlightLines removido — agora usar highlightCards após a tabela)

      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.setTextColor(75, 85, 99);
      doc.text(ep.label, marginX, y);

      doc.setFont("helvetica", "bold");
      doc.setTextColor(31, 41, 55);
      const labelW = doc.getTextWidth(labelText);
      doc.text(labelText, pageWidth - marginX - labelW, y);

      y += 8;

      const barX = marginX;
      const barW = pageWidth - marginX * 2;
      const barH = 6;

      // Track
      doc.setFillColor(229, 231, 235);
      doc.roundedRect(barX, y, barW, barH, 3, 3, "F");
      // Fill (orange para diferenciar da meta principal)
      const fillW = (pct / 100) * barW;
      if (fillW > 0) {
        doc.setFillColor(251, 146, 60);
        doc.roundedRect(barX, y, fillW, barH, 3, 3, "F");
      }

      y += barH + 10;

      // Extra lines (Total, Ticket Médio, etc.)
      if (ep.extraLines && ep.extraLines.length > 0) {
        ep.extraLines.forEach((el) => {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(9.5);
          doc.setTextColor(107, 114, 128);
          doc.text(el.label, marginX, y);

          const c = el.color ?? [31, 41, 55];
          doc.setFont("helvetica", "bold");
          doc.setTextColor(c[0], c[1], c[2]);
          const w = doc.getTextWidth(el.value);
          doc.text(el.value, pageWidth - marginX - w, y);
          y += 14;
        });
      }

      y += 12;
    });
  }

  /* ---------- CHARTS ---------- */
  if (charts && charts.length > 0) {
    for (const chart of charts) {
      const orientation = chart.orientation ?? "horizontal";
      const limit = chart.maxItems ?? (orientation === "vertical" ? 62 : 8);
      const filtered = orientation === "vertical"
        ? chart.data.slice(0, limit) // mantém zeros para gráficos temporais
        : chart.data.filter((d) => d.value > 0).slice(0, limit);
      if (filtered.length === 0) continue;

      if (chart.pageBreakBefore) {
        doc.addPage();
        doc.setFillColor(255, 255, 255);
        doc.rect(0, 0, pageWidth, pageHeight, "F");
        y = 48;
      }

      const color = chart.color ?? [251, 146, 60];

      if (orientation === "vertical") {
        // ===== Vertical bars (séries temporais) =====
        const chartH = 140;
        const titleH = chart.subtitle ? 28 : 18;
        // Legenda fica na MESMA linha do título (à direita), então não consome altura extra
        const axisH = 20;
        const blockH = titleH + chartH + axisH + 10;

        ensureSpace(blockH + 10);

        // Title (à esquerda) + Legend (à direita, mesma linha) — estilo do print
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.setTextColor(31, 41, 55);
        doc.text(chart.title, marginX, y);

        if (chart.legend && chart.legend.length > 0) {
          // Calcula largura total da legenda para alinhar à direita
          doc.setFont("helvetica", "normal");
          doc.setFontSize(8);
          const items = chart.legend.map((it) => ({
            ...it,
            tw: doc.getTextWidth(it.label),
          }));
          const totalW = items.reduce((s, it) => s + 8 + 3 + it.tw + 10, 0) - 10;
          let lx = pageWidth - marginX - totalW;
          for (const item of items) {
            doc.setFillColor(item.color[0], item.color[1], item.color[2]);
            doc.roundedRect(lx, y - 6, 8, 8, 1, 1, "F");
            doc.setTextColor(75, 85, 99);
            doc.setFont("helvetica", "normal");
            doc.setFontSize(8);
            doc.text(item.label, lx + 11, y);
            lx += 8 + 3 + item.tw + 10;
          }
        }
        y += 14;

        if (chart.subtitle) {
          doc.setFont("helvetica", "normal");
          doc.setFontSize(9);
          doc.setTextColor(107, 114, 128);
          doc.text(chart.subtitle, marginX, y);
          y += 10;
        }

        const yAxisW = 24;
        const chartX = marginX + yAxisW;
        const chartW = pageWidth - marginX * 2 - yAxisW;
        const chartTop = y;
        const chartBottom = y + chartH;
        const maxValue = Math.max(...filtered.map((d) => d.value), 1);

        // Y axis grid (4 lines)
        doc.setDrawColor(229, 231, 235);
        doc.setLineWidth(0.4);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7.5);
        doc.setTextColor(156, 163, 175);
        for (let i = 0; i <= 4; i++) {
          const gy = chartTop + (chartH * i) / 4;
          doc.line(chartX, gy, chartX + chartW, gy);
          const val = Math.round(maxValue - (maxValue * i) / 4);
          doc.text(String(val), marginX, gy + 2.5);
        }

        // Bars
        const n = filtered.length;
        const slot = chartW / n;
        const barW = Math.min(slot * 0.7, 22);

        filtered.forEach((d, i) => {
          if (d.value <= 0) return;
          const totalH = (d.value / maxValue) * chartH;
          const bx = chartX + i * slot + (slot - barW) / 2;
          const topY = chartBottom - totalH;

          let hasGap = false;
          let gapOverflow = false;
          if (d.segments && d.segments.length > 0) {
            let cursorY = chartBottom;
            d.segments.forEach((seg, idx) => {
              if (seg.value <= 0) return;
              const segH = (seg.value / maxValue) * chartH;
              const segY = cursorY - segH;
              doc.setFillColor(seg.color[0], seg.color[1], seg.color[2]);
              const isTop = idx === d.segments!.length - 1
                || d.segments!.slice(idx + 1).every((s) => s.value <= 0);
              if (isTop) {
                doc.roundedRect(bx, segY, barW, segH, 1.5, 1.5, "F");
              } else {
                doc.rect(bx, segY, barW, segH, "F");
              }
              // Label do segmento de GAP (índice 2): "+N" sempre visível
              const isGap = idx === 2;
              if (isGap) {
                hasGap = true;
                doc.setFont("helvetica", "bold");
                doc.setFontSize(6.5);
                const txt = `+${seg.value}`;
                const tw = doc.getTextWidth(txt);
                if (segH >= 7) {
                  // Cabe dentro: texto branco centralizado no segmento
                  doc.setTextColor(255, 255, 255);
                  doc.text(txt, bx + barW / 2 - tw / 2, segY + segH / 2 + 2);
                } else {
                  // Não cabe: desenha acima do segmento na cor do gap (rosa)
                  gapOverflow = true;
                  doc.setTextColor(seg.color[0], seg.color[1], seg.color[2]);
                  doc.text(txt, bx + barW / 2 - tw / 2, segY - 2);
                }
              }
              cursorY = segY;
            });
          } else {
            doc.setFillColor(color[0], color[1], color[2]);
            doc.roundedRect(bx, topY, barW, totalH, 1.5, 1.5, "F");
          }

          // Label no topo: se há gap, mostra (projeção + gap); senão valor total
          if (totalH > 8) {
            let topTxt: string;
            if (hasGap && d.segments) {
              const proj = d.segments[1]?.value ?? 0;
              const gap = d.segments[2]?.value ?? 0;
              topTxt = `+${proj + gap}`;
            } else {
              topTxt = String(d.value);
            }
            doc.setFont("helvetica", "bold");
            doc.setFontSize(7);
            doc.setTextColor(31, 41, 55);
            const tw = doc.getTextWidth(topTxt);
            // Se o "+N" do gap foi pra cima, sobe o total mais para não sobrepor
            const offsetY = gapOverflow ? -11 : -2;
            doc.text(topTxt, bx + barW / 2 - tw / 2, topY + offsetY);
          }
        });
        });

        // X axis labels (skip some if too many)
        const labelStep = Math.max(1, Math.ceil(n / 15));
        doc.setFont("helvetica", "normal");
        doc.setFontSize(7);
        doc.setTextColor(107, 114, 128);
        filtered.forEach((d, i) => {
          if (i % labelStep !== 0 && i !== n - 1) return;
          const bx = chartX + i * slot + slot / 2;
          const tw = doc.getTextWidth(d.label);
          doc.text(d.label, bx - tw / 2, chartBottom + 10);
        });

        y = chartBottom + axisH + 8;
      } else {
        // ===== Horizontal bars (default) =====
        const rowHeight = 14;
        const titleH = 18;
        const maxRows = filtered.length;
        const blockH = titleH + maxRows * rowHeight + 8;

        // Só chama ensureSpace se o gráfico NÃO veio logo após um pageBreakBefore;
        // assim, gráficos consecutivos compartilham a mesma página.
        if (!chart.pageBreakBefore) {
          ensureSpace(blockH + 6);
        }

        doc.setFont("helvetica", "bold");
        doc.setFontSize(10.5);
        doc.setTextColor(31, 41, 55);
        doc.text(chart.title, marginX, y);
        y += titleH - 6;

        const labelColW = 180;
        const valueColW = 36;
        const chartX = marginX + labelColW;
        const chartW = pageWidth - marginX - chartX - valueColW - 6;
        const maxValue = Math.max(...filtered.map((d) => d.value), 1);

        filtered.forEach((d) => {
          const barH = 8;
          const rowY = y + (rowHeight - barH) / 2;

          doc.setFont("helvetica", "normal");
          doc.setFontSize(8.5);
          doc.setTextColor(75, 85, 99);
          let label = d.label;
          while (doc.getTextWidth(label) > labelColW - 8 && label.length > 3) {
            label = label.slice(0, -1);
          }
          if (label !== d.label) label = label.slice(0, -1) + "…";
          doc.text(label, marginX, rowY + barH - 1);

          doc.setFillColor(243, 244, 246);
          doc.roundedRect(chartX, rowY, chartW, barH, 2, 2, "F");

          const w = (d.value / maxValue) * chartW;
          if (w > 0) {
            doc.setFillColor(color[0], color[1], color[2]);
            doc.roundedRect(chartX, rowY, w, barH, 2, 2, "F");
          }

          doc.setFont("helvetica", "bold");
          doc.setFontSize(8.5);
          doc.setTextColor(31, 41, 55);
          doc.text(String(d.value), chartX + chartW + 6, rowY + barH - 1);

          y += rowHeight;
        });

        y += 10;
      }
    }
  }

  /* ---------- SHARE NOTE (optional, discreet) ---------- */
  if (shareNote) {
    ensureSpace(20);
    doc.setFont("helvetica", "italic");
    doc.setFontSize(8.5);
    doc.setTextColor(156, 163, 175); // gray-400
    doc.text(shareNote, marginX, y);
  }

  /* ---------- FOOTER ---------- */
  drawFooter();

  return doc.output("blob");
}

/* ---------- WhatsApp share ---------- */

export async function shareKpiPdfWhatsApp(params: BuildKpiPdfParams) {
  const blob = await buildKpiPdf(params);
  const fileName = `kpis-comercial-${new Date().toISOString().split("T")[0]}.pdf`;
  const file = new File([blob], fileName, { type: "application/pdf" });

  const periodoFmt = formatPeriodo(params.periodo);
  const metaLine = params.meta
    ? `\nMeta: ${params.meta.realizado}/${params.meta.metaValor}${
        params.meta.unidade ? " " + params.meta.unidade : ""
      } (${params.meta.percentual.toFixed(1).replace(".", ",")}%)`
    : "";

  const shareText = `${params.title ?? "Painel Comercial – KPIs"}${
    periodoFmt ? `\nPeríodo: ${periodoFmt}` : ""
  }${metaLine}\n\n${params.rows.map((r) => `• ${r.label}: ${r.value}`).join("\n")}`;

  const navAny = navigator as Navigator & {
    canShare?: (data: { files?: File[] }) => boolean;
    share?: (data: { files?: File[]; text?: string; title?: string }) => Promise<void>;
  };

  if (navAny.canShare?.({ files: [file] }) && navAny.share) {
    try {
      await navAny.share({ files: [file], text: shareText, title: params.title });
      return;
    } catch (err) {
      if ((err as Error)?.name === "AbortError") return;
    }
  }

  // Fallback: download PDF + open WhatsApp Web
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);

  const waUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  window.open(waUrl, "_blank", "noopener,noreferrer");
}
