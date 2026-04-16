import jsPDF from "jspdf";
import logoK2 from "@/assets/logo-k2-white.png";

export interface KpiCard {
  label: string;
  value: string;
  hint?: string;
  /** Hex accent color for the card (border + value). Defaults to cyan. */
  accent?: string;
  /** Optional one-letter icon glyph rendered in a colored square (e.g. "M", "%", "V", "I"). */
  icon?: string;
}

interface BuildKpiPdfParams {
  title: string;
  subtitle?: string;
  periodo?: string;
  kpis: KpiCard[];
}

/** Convert imported asset URL to dataURL so jsPDF can embed it. */
async function toDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const n =
    h.length === 3
      ? h
          .split("")
          .map((c) => c + c)
          .join("")
      : h;
  const num = parseInt(n, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export async function buildKpiPdf({
  title,
  subtitle,
  periodo,
  kpis,
}: BuildKpiPdfParams): Promise<Blob> {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  // ---------- Background (dark) ----------
  doc.setFillColor(5, 9, 22); // #050916
  doc.rect(0, 0, pageWidth, pageHeight, "F");

  // ---------- Header band with subtle gradient (simulated by stacked rects) ----------
  const headerH = 110;
  for (let i = 0; i < headerH; i++) {
    const t = i / headerH;
    const r = Math.round(8 + (15 - 8) * t);
    const g = Math.round(15 + (25 - 15) * t);
    const b = Math.round(35 + (55 - 35) * t);
    doc.setFillColor(r, g, b);
    doc.rect(0, i, pageWidth, 1, "F");
  }
  // Cyan accent stripe
  doc.setFillColor(34, 211, 238);
  doc.rect(0, headerH, pageWidth, 2, "F");

  // ---------- Logo ----------
  const logoData = await toDataUrl(logoK2);
  if (logoData) {
    try {
      doc.addImage(logoData, "PNG", 40, 28, 110, 50, undefined, "FAST");
    } catch {
      // ignore image errors
    }
  }

  // ---------- Title block (right of logo) ----------
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.text(title, 170, 55);

  if (subtitle) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(180, 200, 220);
    doc.text(subtitle, 170, 73);
  }

  // ---------- Período pill ----------
  let cursorY = headerH + 30;
  if (periodo) {
    doc.setFillColor(34, 211, 238, 0.12 as unknown as number);
    // Use a flat fill (jsPDF rgb only)
    doc.setFillColor(15, 30, 45);
    doc.setDrawColor(34, 211, 238);
    doc.setLineWidth(0.8);
    const pillText = `Período: ${periodo}`;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    const textW = doc.getTextWidth(pillText);
    const pillW = textW + 24;
    doc.roundedRect(40, cursorY - 14, pillW, 22, 11, 11, "FD");
    doc.setTextColor(125, 211, 252);
    doc.text(pillText, 40 + 12, cursorY + 1);
    cursorY += 26;
  }

  // ---------- KPI Cards grid (2 columns) ----------
  const marginX = 40;
  const gap = 16;
  const cols = 2;
  const cardW = (pageWidth - marginX * 2 - gap * (cols - 1)) / cols;
  const cardH = 110;

  kpis.forEach((kpi, idx) => {
    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = marginX + col * (cardW + gap);
    const y = cursorY + row * (cardH + gap);

    const accentHex = kpi.accent ?? "#22d3ee";
    const [ar, ag, ab] = hexToRgb(accentHex);

    // Card background (glass-like dark)
    doc.setFillColor(15, 23, 42); // slate-900
    doc.setDrawColor(255, 255, 255);
    doc.setLineWidth(0.6);
    doc.roundedRect(x, y, cardW, cardH, 14, 14, "F");

    // Border with accent on left edge
    doc.setFillColor(ar, ag, ab);
    doc.roundedRect(x, y, 4, cardH, 2, 2, "F");

    // Subtle outline
    doc.setDrawColor(60, 70, 90);
    doc.setLineWidth(0.5);
    doc.roundedRect(x, y, cardW, cardH, 14, 14, "S");

    // Icon square (top-right)
    const iconSize = 32;
    const iconX = x + cardW - iconSize - 16;
    const iconY = y + 16;
    doc.setFillColor(ar, ag, ab);
    doc.roundedRect(iconX, iconY, iconSize, iconSize, 8, 8, "F");
    if (kpi.icon) {
      doc.setTextColor(5, 9, 22);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(16);
      const tw = doc.getTextWidth(kpi.icon);
      doc.text(kpi.icon, iconX + (iconSize - tw) / 2, iconY + 22);
    }

    // Label (uppercase, muted)
    doc.setTextColor(148, 163, 184); // slate-400
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.text(kpi.label.toUpperCase(), x + 20, y + 28);

    // Value (large, accent color)
    doc.setTextColor(ar, ag, ab);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(26);
    doc.text(kpi.value, x + 20, y + 64);

    // Hint
    if (kpi.hint) {
      doc.setTextColor(203, 213, 225); // slate-300
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      const hintLines = doc.splitTextToSize(kpi.hint, cardW - 40);
      doc.text(hintLines, x + 20, y + 84);
    }
  });

  // ---------- Footer ----------
  doc.setDrawColor(34, 211, 238);
  doc.setLineWidth(0.5);
  doc.line(40, pageHeight - 40, pageWidth - 40, pageHeight - 40);
  doc.setFontSize(8.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Gerado em ${new Date().toLocaleString("pt-BR")}`,
    40,
    pageHeight - 24
  );
  const brand = "K2 Network • Painel Comercial";
  const bw = doc.getTextWidth(brand);
  doc.text(brand, pageWidth - 40 - bw, pageHeight - 24);

  return doc.output("blob");
}

export async function shareKpiPdfWhatsApp(params: BuildKpiPdfParams) {
  const blob = await buildKpiPdf(params);
  const fileName = `kpis-comercial-${new Date().toISOString().split("T")[0]}.pdf`;
  const file = new File([blob], fileName, { type: "application/pdf" });

  const shareText = `${params.title}${params.periodo ? `\nPeríodo: ${params.periodo}` : ""}\n\n${params.kpis
    .map((k) => `• ${k.label}: ${k.value}${k.hint ? ` (${k.hint})` : ""}`)
    .join("\n")}`;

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
