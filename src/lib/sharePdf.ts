import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

interface KpiRow {
  label: string;
  value: string;
}

interface BuildKpiPdfParams {
  title: string;
  subtitle?: string;
  periodo?: string;
  kpis: KpiRow[];
}

export function buildKpiPdf({ title, subtitle, periodo, kpis }: BuildKpiPdfParams): Blob {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();

  // Header
  doc.setFillColor(5, 9, 22);
  doc.rect(0, 0, pageWidth, 80, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.text(title, 40, 40);
  if (subtitle) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.setTextColor(180, 200, 220);
    doc.text(subtitle, 40, 60);
  }

  let cursorY = 110;
  doc.setTextColor(30, 30, 30);
  if (periodo) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.text(`Período: ${periodo}`, 40, cursorY);
    cursorY += 16;
  }

  autoTable(doc, {
    startY: cursorY,
    head: [["Indicador", "Valor"]],
    body: kpis.map((k) => [k.label, k.value]),
    styles: { font: "helvetica", fontSize: 11, cellPadding: 8 },
    headStyles: { fillColor: [34, 211, 238], textColor: 5, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [245, 248, 252] },
    columnStyles: { 1: { halign: "right", fontStyle: "bold" } },
    margin: { left: 40, right: 40 },
  });

  // Footer
  const pageHeight = doc.internal.pageSize.getHeight();
  doc.setFontSize(9);
  doc.setTextColor(120, 120, 120);
  doc.text(
    `Gerado em ${new Date().toLocaleString("pt-BR")} • K2 Network`,
    40,
    pageHeight - 24
  );

  return doc.output("blob");
}

export async function shareKpiPdfWhatsApp(params: BuildKpiPdfParams) {
  const blob = buildKpiPdf(params);
  const fileName = `kpis-comercial-${new Date().toISOString().split("T")[0]}.pdf`;
  const file = new File([blob], fileName, { type: "application/pdf" });

  const shareText = `${params.title}${params.periodo ? `\nPeríodo: ${params.periodo}` : ""}\n\n${params.kpis
    .map((k) => `• ${k.label}: ${k.value}`)
    .join("\n")}`;

  // Try Web Share API with files (mobile)
  const navAny = navigator as Navigator & {
    canShare?: (data: { files?: File[] }) => boolean;
    share?: (data: { files?: File[]; text?: string; title?: string }) => Promise<void>;
  };

  if (navAny.canShare?.({ files: [file] }) && navAny.share) {
    try {
      await navAny.share({ files: [file], text: shareText, title: params.title });
      return;
    } catch (err) {
      // user cancelled or failed — fallback below
      if ((err as Error)?.name === "AbortError") return;
    }
  }

  // Fallback: download PDF + open WhatsApp Web with text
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
