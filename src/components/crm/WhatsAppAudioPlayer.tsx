import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Loader2 } from "lucide-react";

/**
 * Player de áudio inbound do WhatsApp Cloud (Meta). Recebe o `media_id`
 * armazenado em `whatsapp_messages.metadata.raw.audio.id` e baixa o binário
 * via edge function autenticada `whatsapp-media-proxy`.
 */
export function WhatsAppAudioPlayer({ mediaId }: { mediaId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const token = session?.access_token;
        if (!token) throw new Error("Sessão expirada");
        const projectRef = (import.meta as any).env?.VITE_SUPABASE_PROJECT_ID;
        const fnUrl = `https://${projectRef}.supabase.co/functions/v1/whatsapp-media-proxy?media_id=${encodeURIComponent(mediaId)}`;
        const resp = await fetch(fnUrl, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!resp.ok) {
          const t = await resp.text().catch(() => "");
          throw new Error(`HTTP ${resp.status} ${t.slice(0, 120)}`);
        }
        const blob = await resp.blob();
        if (cancelled) return;
        createdUrl = URL.createObjectURL(blob);
        setUrl(createdUrl);
      } catch (e: any) {
        if (!cancelled) setError(e?.message ?? "Falha ao baixar áudio");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [mediaId]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-xs opacity-80">
        <Loader2 className="h-3 w-3 animate-spin" /> Carregando áudio…
      </div>
    );
  }
  if (error) {
    return <div className="text-xs text-rose-300">⚠ {error}</div>;
  }
  if (!url) return null;
  return (
    <audio
      controls
      src={url}
      className="max-w-full"
      style={{ height: 32 }}
    />
  );
}

export default WhatsAppAudioPlayer;
