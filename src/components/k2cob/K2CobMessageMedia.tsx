import { FileText, Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

interface Props {
  mediaUrl: string | null;
  mediaType: string | null;
  body: string | null;
}

function kindOf(mediaType: string | null): "image" | "audio" | "video" | "document" | null {
  if (!mediaType) return null;
  const t = mediaType.toLowerCase();
  if (t === "image" || t.startsWith("image/") || t === "sticker") return "image";
  if (t === "audio" || t.startsWith("audio/") || t === "voice" || t === "ptt") return "audio";
  if (t === "video" || t.startsWith("video/")) return "video";
  return "document";
}

/**
 * Baixa o arquivo via fetch e abre como blob: URL.
 * Contorna bloqueios do Chrome/antivírus/filtro corporativo
 * para o domínio bruto do Storage (*.supabase.co).
 */
async function openViaBlob(url: string, download = false, filename = "anexo") {
  const res = await fetch(url, { mode: "cors" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  if (download) {
    const a = document.createElement("a");
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } else {
    window.open(objUrl, "_blank", "noopener,noreferrer");
  }
  setTimeout(() => URL.revokeObjectURL(objUrl), 60_000);
}

export function K2CobMessageMedia({ mediaUrl, mediaType, body }: Props) {
  const kind = kindOf(mediaType);
  const [loading, setLoading] = useState(false);

  if (!mediaUrl || !kind) {
    return <>{body || <em className="opacity-70">[mídia]</em>}</>;
  }

  const handleOpen = async (e: React.MouseEvent, download = false) => {
    e.preventDefault();
    if (loading) return;
    try {
      setLoading(true);
      const filename = mediaUrl.split("?")[0].split("/").pop() || "anexo";
      await openViaBlob(mediaUrl, download, filename);
    } catch (err: any) {
      console.error("[media] falha ao abrir anexo", err);
      toast.error("Não foi possível abrir o anexo. Tente baixar.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-1.5">
      {kind === "image" && (
        <a href={mediaUrl} onClick={(e) => handleOpen(e, false)} className="block cursor-pointer">
          <img
            src={mediaUrl}
            alt={body || "imagem"}
            className="max-h-72 w-auto rounded-md border border-black/20 object-contain bg-black/10"
            loading="lazy"
          />
        </a>
      )}
      {kind === "audio" && (
        <audio
          src={mediaUrl}
          controls
          preload="metadata"
          style={{ width: 280, minWidth: 280 }}
          className="block"
        />
      )}
      {kind === "video" && (
        <video src={mediaUrl} controls preload="metadata" className="max-h-72 w-auto rounded-md" />
      )}
      {kind === "document" && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={(e) => handleOpen(e, false)}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-md border border-black/20 bg-black/20 px-2.5 py-1.5 text-xs hover:bg-black/30 disabled:opacity-60"
          >
            <FileText className="h-4 w-4" />
            <span>{loading ? "Abrindo…" : "Abrir documento"}</span>
          </button>
          <button
            type="button"
            onClick={(e) => handleOpen(e, true)}
            disabled={loading}
            title="Baixar"
            className="inline-flex items-center gap-1 rounded-md border border-black/20 bg-black/10 px-2 py-1.5 text-xs hover:bg-black/30 disabled:opacity-60"
          >
            <Download className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {body && <div className="whitespace-pre-wrap break-words">{body}</div>}
    </div>
  );
}
