import { FileText, Download, Image as ImageIcon } from "lucide-react";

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

export function K2CobMessageMedia({ mediaUrl, mediaType, body }: Props) {
  const kind = kindOf(mediaType);

  if (!mediaUrl || !kind) {
    return <>{body || <em className="opacity-70">[mídia]</em>}</>;
  }

  return (
    <div className="space-y-1.5">
      {kind === "image" && (
        <a href={mediaUrl} target="_blank" rel="noreferrer" className="block">
          <img
            src={mediaUrl}
            alt={body || "imagem"}
            className="max-h-72 w-auto rounded-md border border-black/20 object-contain bg-black/10"
            loading="lazy"
          />
        </a>
      )}
      {kind === "audio" && (
        <audio src={mediaUrl} controls preload="metadata" className="w-full max-w-[260px]" />
      )}
      {kind === "video" && (
        <video src={mediaUrl} controls preload="metadata" className="max-h-72 w-auto rounded-md" />
      )}
      {kind === "document" && (
        <a
          href={mediaUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-2 rounded-md border border-black/20 bg-black/20 px-2.5 py-1.5 text-xs hover:bg-black/30"
        >
          <FileText className="h-4 w-4" />
          <span>Abrir documento</span>
          <Download className="h-3.5 w-3.5 opacity-70" />
        </a>
      )}
      {body && <div className="whitespace-pre-wrap break-words">{body}</div>}
    </div>
  );
}
