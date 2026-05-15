import { useEffect, useState } from "react";
import { ShieldAlert, X, RefreshCw, Smartphone, Monitor, Tablet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

interface SecurityEvent {
  id: string;
  user_id: string;
  user_name: string | null;
  user_email: string | null;
  event_type: string;
  severity: string;
  page_url: string | null;
  device_type: string | null;
  user_agent: string | null;
  details: any;
  created_at: string;
}

const EVENT_LABEL: Record<string, string> = {
  session_started: "Sessão iniciada",
  copy: "Copiou texto",
  cut: "Recortou texto",
  paste: "Colou texto",
  contextmenu: "Botão direito do mouse",
  printscreen_key: "Tecla Print Screen",
  print_shortcut: "Atalho de impressão (Ctrl+P)",
  save_shortcut: "Atalho de salvar (Ctrl+S)",
  devtools_shortcut: "Atalho do DevTools",
  devtools_opened: "DevTools aberto (heurística)",
  tab_hidden: "Trocou de aba/janela",
};

const SEV_STYLE: Record<string, string> = {
  info: "border-slate-500/30 bg-slate-500/10 text-slate-300",
  warn: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  alert: "border-rose-500/40 bg-rose-500/10 text-rose-300",
};

const DeviceIcon = ({ device }: { device?: string | null }) => {
  if (device === "mobile") return <Smartphone className="h-3 w-3" />;
  if (device === "tablet") return <Tablet className="h-3 w-3" />;
  return <Monitor className="h-3 w-3" />;
};

interface Props {
  open: boolean;
  onClose: () => void;
}

const SecurityEventsModal = ({ open, onClose }: Props) => {
  const [events, setEvents] = useState<SecurityEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<"all" | "warn" | "alert">("all");

  async function load() {
    setLoading(true);
    let q = supabase
      .from("security_events" as any)
      .select("*")
      .order("created_at", { ascending: false })
      .limit(500);
    if (filter !== "all") q = q.eq("severity", filter);
    const { data } = await q;
    setEvents((data ?? []) as unknown as SecurityEvent[]);
    setLoading(false);
  }

  useEffect(() => {
    if (open) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, filter]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-5xl max-h-[85vh] flex flex-col rounded-2xl border border-white/10 bg-[#0b1426] shadow-2xl overflow-hidden">
        <header className="flex items-center justify-between gap-4 px-5 py-3 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/15">
              <ShieldAlert className="h-4 w-4 text-rose-400" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100">Monitoria de Segurança</h2>
              <p className="text-[11px] text-slate-400">Eventos suspeitos capturados silenciosamente</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-full border border-white/10 bg-white/5 p-0.5">
              {(["all", "warn", "alert"] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={`px-2.5 py-1 rounded-full text-[10px] font-medium transition-colors ${
                    filter === f ? "bg-cyan-500/20 text-cyan-300" : "text-slate-400 hover:text-white"
                  }`}
                >
                  {f === "all" ? "Todos" : f === "warn" ? "Atenção" : "Alerta"}
                </button>
              ))}
            </div>
            <button
              onClick={load}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 text-slate-400 hover:text-white hover:bg-white/5"
              title="Recarregar"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-full border border-white/10 text-slate-400 hover:text-white hover:bg-white/5"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-4">
          {loading ? (
            <p className="text-center text-sm text-slate-400 py-12">Carregando...</p>
          ) : events.length === 0 ? (
            <p className="text-center text-sm text-slate-400 py-12">Nenhum evento registrado.</p>
          ) : (
            <table className="min-w-full text-left text-xs text-slate-200">
              <thead className="sticky top-0 bg-[#0b1426]">
                <tr className="text-[10px] uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2">Quando</th>
                  <th className="px-3 py-2">Usuário</th>
                  <th className="px-3 py-2">Evento</th>
                  <th className="px-3 py-2">Página</th>
                  <th className="px-3 py-2">Dispositivo</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id} className="border-t border-white/5 hover:bg-white/5">
                    <td className="px-3 py-2 text-slate-400 whitespace-nowrap">
                      {new Date(e.created_at).toLocaleString("pt-BR")}
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-slate-100">{e.user_name ?? "—"}</div>
                      <div className="text-[10px] text-slate-500">{e.user_email}</div>
                    </td>
                    <td className="px-3 py-2">
                      <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${SEV_STYLE[e.severity] ?? SEV_STYLE.info}`}>
                        {EVENT_LABEL[e.event_type] ?? e.event_type}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-slate-400 max-w-[220px] truncate" title={e.page_url ?? ""}>
                      {e.page_url ?? "—"}
                    </td>
                    <td className="px-3 py-2">
                      <span className="inline-flex items-center gap-1 text-slate-300">
                        <DeviceIcon device={e.device_type} />
                        <span className="capitalize text-[11px]">{e.device_type ?? "—"}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};

export default SecurityEventsModal;
