import jsPDF from "jspdf";
import logoK2 from "@/assets/logo-k2-white.png";

export interface KpiCard {
  label: string;
  value: string;
  hint?: string;
  /** Hex accent color (used in value text). Defaults to cyan. */
  accent?: string;
}

export interface MetaSummary {
  metaValor: number;
  realizado: number;
  percentual: number;
  unidade?: string; // ex: "instalações"
}

interface BuildKpiPdfParams {
  title: string;
  subtitle?: string;
  /** Período em formato livre, mas idealmente "dd/MM/yyyy a dd/MM/yyyy" */
  periodo?: string;
  meta?: MetaSummary;
  /** Cards principais (ideal: 4, renderizados em grid 2x2). */
  kpis: KpiCard[];
}

/* ---------- helpers ---------- */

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
      ? h.split("").map((c) => c + c).join("")
      : h;
  const num = parseInt(n, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function formatDateBR(iso: string): string {
  // Aceita "yyyy-mm-dd" ou já formatado
  if (/^\d{4}-\d{2}-\d{2}/.test(iso)) {
    const [y, m, d] = iso.substring(0, 10).split("-");
    return `${d}/${m}/${y}`;
  }
  return iso;
}

function formatPeriodo(periodo?: string): string | undefined {
  if (!periodo) return undefined;
  // Tenta converter "yyyy-mm-dd a yyyy-mm-dd"
  const parts = periodo.split(/\s+a\s+/);
  if (parts.length === 2) {
    return `${formatDateBR(parts[0])} a ${formatDateBR(parts[1])}`;
  }
  return periodo;
}

/* ---------- PDF builder ---------- */

export async function buildKpiPdf({
  title,
  subtitle,
  periodo,
  meta,
  kpis,
}: BuildKpiPdfParams): Promise<Blob> {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const periodoFmt = formatPeriodo(periodo);

  // Background dark
  doc.setFillColor(5, 9, 22); // #050916
  doc.rect(0, 0, pageWidth, pageHeight, "F");

  /* ---------- HEADER ---------- */
  const headerH = 130;
  // gradient-ish band
  for (let i = 0; i < headerH; i++) {
    const t = i / headerH;
    const r = Math.round(8 + (18 - 8) * t);
    const g = Math.round(15 + (28 - 15) * t);
    const b = Math.round(35 + (60 - 35) * t);
    doc.setFillColor(r, g, b);
    doc.rect(0, i, pageWidth, 1, "F");
  }
  // accent stripe
  doc.setFillColor(34, 211, 238);
  doc.rect(0, headerH, pageWidth, 2, "F");

  // Logo (left)
  const logoData = await toDataUrl(logoK2);
  if (logoData) {
    try {
      doc.addImage(logoData, "PNG", 40, 32, 100, 46, undefined, "FAST");
    } catch {
      /* ignore */
    }
  }

  // Title block (right of logo)
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text(title, 160, 56);

  if (subtitle) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(180, 200, 220);
    doc.text(subtitle, 160, 72);
  }

  // Período + Geração (right side, small)
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(148, 163, 184);
  const rightX = pageWidth - 40;
  if (periodoFmt) {
    const t = `Período: ${periodoFmt}`;
    doc.text(t, rightX - doc.getTextWidth(t), 56);
  }
  const geradoEm = `Gerado em: ${new Date().toLocaleString("pt-BR")}`;
  doc.text(geradoEm, rightX - doc.getTextWidth(geradoEm), 72);

  // "Compartilhar:" label discreta no topo direito
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(110, 231, 183);
  const shareLabel = "Compartilhar via WhatsApp";
  doc.text(shareLabel, rightX - doc.getTextWidth(shareLabel), 96);

  /* ---------- META BAR (full width) ---------- */
  let cursorY = headerH + 24;

  if (meta) {
    const barX = 40;
    const barW = pageWidth - 80;
    const barH = 78;

    // card bg
    doc.setFillColor(15, 23, 42);
    doc.roundedRect(barX, cursorY, barW, barH, 12, 12, "F");
    doc.setDrawColor(34, 197, 94);
    doc.setLineWidth(0.6);
    doc.roundedRect(barX, cursorY, barW, barH, 12, 12, "S");

    // Left: Meta do mês
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(148, 163, 184);
    doc.text("META DO MÊS", barX + 18, cursorY + 22);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(22);
    doc.setTextColor(255, 255, 255);
    const metaTxt = `${meta.metaValor}${meta.unidade ? " " + meta.unidade : ""}`;
    doc.text(metaTxt, barX + 18, cursorY + 50);

    // Right: % da meta + progress
    const rightColX = barX + barW * 0.42;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(148, 163, 184);
    doc.text("% DA META ATINGIDA", rightColX, cursorY + 22);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(22);
    doc.setTextColor(34, 197, 94);
    const pct = meta.percentual.toFixed(1).replace(".", ",") + "%";
    doc.text(pct, rightColX, cursorY + 50);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(203, 213, 225);
    const detail = `(${meta.realizado} / ${meta.metaValor}${meta.unidade ? " " + meta.unidade : ""})`;
    doc.text(detail, rightColX + doc.getTextWidth(pct) + 8, cursorY + 48);

    // Progress bar
    const pbX = rightColX;
    const pbY = cursorY + 60;
    const pbW = barW - (rightColX - barX) - 18;
    const pbH = 6;
    doc.setFillColor(30, 41, 59);
    doc.roundedRect(pbX, pbY, pbW, pbH, 3, 3, "F");
    const fillW = Math.max(0, Math.min(100, meta.percentual)) / 100 * pbW;
    doc.setFillColor(34, 197, 94);
    if (fillW > 0) doc.roundedRect(pbX, pbY, fillW, pbH, 3, 3, "F");

    cursorY += barH + 18;
  }

  /* ---------- KPI GRID 2x2 ---------- */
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

    // Card bg
    doc.setFillColor(15, 23, 42);
    doc.roundedRect(x, y, cardW, cardH, 14, 14, "F");

    // Subtle border
    doc.setDrawColor(51, 65, 85);
    doc.setLineWidth(0.5);
    doc.roundedRect(x, y, cardW, cardH, 14, 14, "S");

    // Top accent line
    doc.setFillColor(ar, ag, ab);
    doc.roundedRect(x, y, cardW, 3, 1.5, 1.5, "F");

    // Label
    doc.setTextColor(148, 163, 184);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.text(kpi.label.toUpperCase(), x + 20, y + 30);

    // Value
    doc.setTextColor(ar, ag, ab);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(34);
    doc.text(kpi.value, x + 20, y + 72);

    // Hint
    if (kpi.hint) {
      doc.setTextColor(203, 213, 225);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      const hintLines = doc.splitTextToSize(kpi.hint, cardW - 40);
      doc.text(hintLines, x + 20, y + 92);
    }
  });

  /* ---------- FOOTER ---------- */
  // separator
  doc.setDrawColor(34, 211, 238);
  doc.setLineWidth(0.5);
  doc.line(40, pageHeight - 50, pageWidth - 40, pageHeight - 50);

  // Left: brand
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(148, 163, 184);
  doc.text("K2 Network • Painel Comercial", 40, pageHeight - 30);

  // Right: WhatsApp share pill
  const pillText = "📱  Enviar por WhatsApp";
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  const pillTextW = doc.getTextWidth(pillText);
  const pillW = pillTextW + 22;
  const pillH = 22;
  const pillX = pageWidth - 40 - pillW;
  const pillY = pageHeight - 30 - 15;
  doc.setFillColor(16, 185, 129);
  doc.roundedRect(pillX, pillY, pillW, pillH, 11, 11, "F");
  doc.setTextColor(255, 255, 255);
  doc.text(pillText, pillX + 11, pillY + 14);

  // Hint label "Compartilhar este relatório"
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(148, 163, 184);
  const hint = "Compartilhar este relatório:";
  doc.text(hint, pillX - doc.getTextWidth(hint) - 10, pillY + 14);

  return doc.output("blob");
}

/* ---------- WhatsApp share ---------- */

export async function shareKpiPdfWhatsApp(params: BuildKpiPdfParams) {
  const blob = await buildKpiPdf(params);
  const fileName = `kpis-comercial-${new Date().toISOString().split("T")[0]}.pdf`;
  const file = new File([blob], fileName, { type: "application/pdf" });

  const periodoFmt = formatPeriodo(params.periodo);
  const metaLine = params.meta
    ? `\nMeta do mês: ${params.meta.realizado}/${params.meta.metaValor}${
        params.meta.unidade ? " " + params.meta.unidade : ""
      } (${params.meta.percentual.toFixed(1).replace(".", ",")}%)`
    : "";

  const shareText = `${params.title}${periodoFmt ? `\nPeríodo: ${periodoFmt}` : ""}${metaLine}\n\n${params.kpis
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
