import { Bell, BellOff, BellRing, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { usePush } from "@/hooks/usePush";

const NotificationBell = () => {
  const { status, busy, subscribe, unsubscribe } = usePush({ autoSubscribe: false });

  const handleClick = async () => {
    if (status === "unsupported") {
      toast.error("Seu navegador não suporta notificações push.");
      return;
    }
    if (status === "denied") {
      toast.error(
        "Notificações bloqueadas. Habilite manualmente nas configurações do navegador para este site."
      );
      return;
    }
    if (status === "granted-subscribed") {
      const ok = window.confirm("Desativar notificações push neste dispositivo?");
      if (!ok) return;
      await unsubscribe();
      toast.success("Notificações desativadas.");
      return;
    }
    // default | granted-unsubscribed → tenta inscrever
    const ok = await subscribe();
    if (ok) toast.success("Notificações ativadas! Você receberá os avisos da K2.");
    else toast.error("Não foi possível ativar as notificações. Verifique as permissões do navegador.");
  };

  const isOn = status === "granted-subscribed";
  const isDenied = status === "denied" || status === "unsupported";

  const Icon = busy ? Loader2 : isOn ? BellRing : isDenied ? BellOff : Bell;

  return (
    <button
      onClick={handleClick}
      disabled={busy}
      title={
        isOn
          ? "Notificações ativadas — clique para desativar"
          : isDenied
          ? "Notificações bloqueadas/indisponíveis"
          : "Ativar notificações push"
      }
      className="relative rounded-lg p-2 text-slate-400 hover:text-white hover:bg-white/5 transition-colors active:scale-95 disabled:opacity-60"
      aria-label="Alternar notificações push"
    >
      <Icon className={`h-5 w-5 ${busy ? "animate-spin" : ""} ${isOn ? "text-cyan-400" : ""}`} />
      {isOn && (
        <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-cyan-400 ring-2 ring-[#040c20]" />
      )}
      {isDenied && (
        <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-[#040c20]" />
      )}
    </button>
  );
};

export default NotificationBell;
