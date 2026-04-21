import { useState, useEffect } from "react";
import { BellRing, X } from "lucide-react";
import { usePush } from "@/hooks/usePush";
import { toast } from "sonner";

const STORAGE_KEY = "k2.pushPromptDismissedAt";
const DISMISS_HOURS = 24;

const PushPermissionBanner = () => {
  const { status, busy, subscribe } = usePush();
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      setDismissed(false);
      return;
    }
    const ts = parseInt(raw, 10);
    if (!isNaN(ts) && Date.now() - ts > DISMISS_HOURS * 60 * 60 * 1000) {
      setDismissed(false);
    }
  }, []);

  // Only show when permission is "default" (user hasn't decided yet) and supported
  if (dismissed) return null;
  if (status !== "default" && status !== "granted-unsubscribed") return null;

  const handleDismiss = () => {
    localStorage.setItem(STORAGE_KEY, String(Date.now()));
    setDismissed(true);
  };

  const handleEnable = async () => {
    const ok = await subscribe();
    if (ok) {
      toast.success("Notificações ativadas!");
      handleDismiss();
    }
  };

  return (
    <div className="mx-4 md:mx-6 mt-3 mb-1 rounded-2xl border border-cyan-400/30 bg-gradient-to-r from-cyan-500/10 to-blue-500/5 px-4 py-3 flex items-center gap-3 animate-fade-in">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-500/20">
        <BellRing className="h-4 w-4 text-cyan-300" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-slate-100">Ative as notificações da K2</p>
        <p className="text-xs text-slate-400">
          Receba comunicados importantes mesmo com o app fechado.
        </p>
      </div>
      <button
        onClick={handleEnable}
        disabled={busy}
        className="shrink-0 rounded-full bg-cyan-500 hover:bg-cyan-400 text-white text-xs font-semibold px-4 py-1.5 transition-colors disabled:opacity-60"
      >
        {busy ? "Ativando..." : "Ativar"}
      </button>
      <button
        onClick={handleDismiss}
        className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:text-white hover:bg-white/5 transition-colors"
        aria-label="Dispensar"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
};

export default PushPermissionBanner;
