import { useState, useEffect } from "react";
import { ShieldAlert, Save, Loader2, Megaphone, Power, PowerOff, Send, Users } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import {
  useActiveAnnouncement,
  useAllAnnouncements,
  useUpsertAnnouncement,
  useDeactivateAnnouncement,
} from "@/hooks/useAnnouncement";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import AnnouncementTicker from "@/components/AnnouncementTicker";
import { supabase } from "@/integrations/supabase/client";
import { glassCardClass, pageBgClass, filterInputClass, pillButtonClass } from "@/lib/theme";

const levelLabels: Record<string, string> = {
  baixo: "🔵 Baixo",
  medio: "🟡 Médio",
  alto: "🔴 Alto",
};

const AdminAnnouncements = () => {
  const { user } = useAuth();
  const hasPermission = user?.permissions?.includes("announcements");
  const isAdmin = user?.role === "admin";

  const { data: activeAnnouncement, isLoading } = useActiveAnnouncement();
  const { data: allAnnouncements = [], isLoading: loadingAll } = useAllAnnouncements();
  const upsert = useUpsertAnnouncement();
  const deactivate = useDeactivateAnnouncement();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [level, setLevel] = useState<"baixo" | "medio" | "alto">("baixo");
  const [active, setActive] = useState(true);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [sendingPush, setSendingPush] = useState(false);
  const [pushMessage, setPushMessage] = useState("");
  const [subscribersCount, setSubscribersCount] = useState<number | null>(null);
  const [uniqueUsersCount, setUniqueUsersCount] = useState<number | null>(null);

  const loadSubscribersCount = async () => {
    try {
      const { count } = await supabase
        .from("push_subscriptions")
        .select("*", { count: "exact", head: true });
      setSubscribersCount(count ?? 0);
      const { data } = await supabase.from("push_subscriptions").select("user_id");
      const unique = new Set((data ?? []).map((r: any) => r.user_id));
      setUniqueUsersCount(unique.size);
    } catch {
      setSubscribersCount(0);
      setUniqueUsersCount(0);
    }
  };

  useEffect(() => {
    if (hasPermission) loadSubscribersCount();
  }, [hasPermission]);

  const handleSendManualPush = async () => {
    const text = pushMessage.trim() || message.trim();
    if (!text) {
      toast.error("Digite uma mensagem para enviar.");
      return;
    }
    setSendingPush(true);
    try {
      const { data, error } = await supabase.functions.invoke("send-push", {
        body: {
          title: "📣 K2 Intranet",
          body: text,
          level: "baixo",
          url: "/",
        },
      });
      if (error) throw error;
      const sent = (data as any)?.sent ?? 0;
      const total = (data as any)?.total ?? 0;
      toast.success(`Push enviado para ${sent}/${total} dispositivos.`);
      setPushMessage("");
      loadSubscribersCount();
    } catch (err: any) {
      toast.error("Erro ao enviar push: " + (err?.message || err));
    } finally {
      setSendingPush(false);
    }
  };

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setCurrentUserId(data.user?.id ?? null);
    });
  }, []);

  useEffect(() => {
    if (activeAnnouncement) {
      setMessage(activeAnnouncement.message);
      setLevel(activeAnnouncement.level);
      setActive(activeAnnouncement.active);
    }
  }, [activeAnnouncement]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) {
      toast.error("A mensagem não pode estar vazia.");
      return;
    }
    upsert.mutate(
      { id: activeAnnouncement?.id, message, level, active },
      {
        onSuccess: () => toast.success("Comunicado salvo com sucesso!"),
        onError: () => toast.error("Erro ao salvar o comunicado."),
      }
    );
  };

  const handleDeactivate = (id: string) => {
    deactivate.mutate(id, {
      onSuccess: () => toast.success("Comunicado desativado."),
      onError: () => toast.error("Erro ao desativar o comunicado."),
    });
  };

  const canDeactivate = (announcementCreatedBy: string | null) => {
    if (isAdmin) return true;
    if (!currentUserId || !announcementCreatedBy) return false;
    return currentUserId === announcementCreatedBy;
  };

  const previewAnnouncement = message.trim()
    ? { message, level, active: true }
    : null;

  return (
    <div className={pageBgClass}>
      <DashboardHeader onMenuToggle={() => setSidebarOpen(!sidebarOpen)} />
      <DashboardSidebar mobileOpen={sidebarOpen} onMobileClose={() => setSidebarOpen(false)} />

      <main className="md:ml-16 pt-14 min-h-screen">
        <div className="p-4 md:p-6 max-w-2xl mx-auto space-y-6">
          {/* Title */}
          <header className="mb-6 animate-fade-in">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/10">
                <Megaphone className="h-4 w-4 text-cyan-400" />
              </div>
              <div>
                <h1 className="text-[20px] md:text-[22px] font-semibold tracking-tight text-slate-50">Gerenciar Comunicado</h1>
                <p className="text-sm text-slate-400 mt-1">Letreiro informativo exibido no topo do dashboard.</p>
              </div>
            </div>
          </header>

          {!hasPermission ? (
            <div className={glassCardClass + " text-center animate-fade-in"}>
              <ShieldAlert className="h-12 w-12 text-red-400 mx-auto mb-4" />
              <h2 className="text-lg font-bold text-slate-100 mb-2">Acesso restrito</h2>
              <p className="text-sm text-slate-400">
                Você não tem permissão para gerenciar os comunicados do letreiro.
              </p>
            </div>
          ) : isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
            </div>
          ) : (
            <>
              <form onSubmit={handleSubmit} className="space-y-6 animate-fade-in" style={{ animationDelay: "0.1s" }}>
                {/* Form Card */}
                <div className={glassCardClass + " space-y-5"}>
                  {/* Message */}
                  <div className="space-y-2">
                    <label htmlFor="message" className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">
                      Mensagem
                    </label>
                    <textarea
                      id="message"
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      rows={4}
                      placeholder="Ex: Fila de atendimentos acima do normal..."
                      className="w-full rounded-lg bg-slate-900/80 border border-white/10 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-cyan-400 resize-y"
                    />
                  </div>

                  {/* Level */}
                  <div className="space-y-2">
                    <label htmlFor="level" className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">
                      Nível de impacto
                    </label>
                    <select
                      id="level"
                      value={level}
                      onChange={(e) => setLevel(e.target.value as "baixo" | "medio" | "alto")}
                      className={filterInputClass + " w-full text-sm py-2"}
                    >
                      <option value="baixo">🔵 Baixo — Informativo</option>
                      <option value="medio">🟡 Médio — Atenção</option>
                      <option value="alto">🔴 Alto — Urgente</option>
                    </select>
                  </div>

                  {/* Active toggle */}
                  <div className="flex items-center gap-3">
                    <input
                      id="active"
                      type="checkbox"
                      checked={active}
                      onChange={(e) => setActive(e.target.checked)}
                      className="h-4 w-4 rounded border-white/10 bg-slate-900 text-cyan-400 focus:ring-cyan-400"
                    />
                    <label htmlFor="active" className="text-sm font-medium text-slate-200">
                      Este comunicado está ativo
                    </label>
                  </div>
                </div>

                {/* Preview */}
                {previewAnnouncement && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">Pré-visualização</p>
                    <div className="rounded-2xl overflow-hidden border border-white/10">
                      <div className="relative">
                        <AnnouncementTicker
                          announcement={previewAnnouncement}
                          preview
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Submit */}
                <button
                  type="submit"
                  disabled={upsert.isPending}
                  className={pillButtonClass + " flex items-center gap-2 px-6 py-2 text-xs"}
                >
                  {upsert.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Salvar comunicado
                </button>
              </form>

              {/* Push manual */}
              <div className={glassCardClass + " space-y-3 animate-fade-in"} style={{ animationDelay: "0.15s" }}>
                <div>
                  <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                    <Send className="h-4 w-4 text-cyan-400" /> Enviar push manual
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Envia uma notificação push para todos os usuários inscritos (PWA instalado + notificações permitidas).
                  </p>
                </div>

                {/* Inscritos */}
                <div className="flex items-center gap-3 rounded-xl border border-cyan-400/20 bg-cyan-500/5 px-3 py-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cyan-500/15">
                    <Users className="h-4 w-4 text-cyan-300" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-slate-400">Inscritos para receber push</p>
                    <p className="text-sm font-semibold text-slate-100">
                      {uniqueUsersCount ?? "—"} {uniqueUsersCount === 1 ? "usuário" : "usuários"}
                      <span className="text-slate-500 font-normal"> · {subscribersCount ?? "—"} {subscribersCount === 1 ? "dispositivo" : "dispositivos"}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={loadSubscribersCount}
                    className="text-[11px] text-cyan-300 hover:text-cyan-200 underline-offset-2 hover:underline"
                  >
                    atualizar
                  </button>
                </div>
                <textarea
                  value={pushMessage}
                  onChange={(e) => setPushMessage(e.target.value)}
                  rows={2}
                  placeholder="Mensagem do push (deixe em branco para usar a mensagem do comunicado acima)"
                  className="w-full rounded-lg bg-slate-900/80 border border-white/10 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-cyan-400 resize-y"
                />
                <button
                  type="button"
                  onClick={handleSendManualPush}
                  disabled={sendingPush}
                  className={pillButtonClass + " flex items-center gap-2 px-6 py-2 text-xs"}
                >
                  {sendingPush ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  Enviar push agora
                </button>
              </div>

              {/* Lista de comunicados */}
              <div className="animate-fade-in" style={{ animationDelay: "0.2s" }}>
                <h2 className="text-sm font-semibold text-slate-200 mb-3">Comunicados existentes</h2>
                {loadingAll ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
                  </div>
                ) : allAnnouncements.length === 0 ? (
                  <p className="text-sm text-slate-400 py-4">Nenhum comunicado cadastrado.</p>
                ) : (
                  <div className="space-y-3">
                    {allAnnouncements.map((ann) => (
                      <div
                        key={ann.id}
                        className={`rounded-2xl border px-4 py-3 flex items-start justify-between gap-3 transition-all duration-300 ${
                          ann.active
                            ? "bg-white/5 border-cyan-400/30"
                            : "bg-white/[0.02] border-white/5 opacity-70"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-xs font-medium text-slate-300">
                              {levelLabels[ann.level] ?? ann.level}
                            </span>
                            {ann.active ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-cyan-300 bg-cyan-500/10 px-2 py-0.5 rounded-full">
                                <Power className="h-3 w-3" /> Ativo
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 bg-slate-800 px-2 py-0.5 rounded-full">
                                <PowerOff className="h-3 w-3" /> Inativo
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-slate-200 line-clamp-2">{ann.message}</p>
                          <p className="text-[11px] text-slate-500 mt-1">
                            Criado em {new Date(ann.created_at).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                          </p>
                        </div>

                        {ann.active && canDeactivate(ann.created_by) && (
                          <button
                            onClick={() => handleDeactivate(ann.id)}
                            disabled={deactivate.isPending}
                            className="shrink-0 flex items-center gap-1.5 text-xs font-medium text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 px-3 py-1.5 rounded-full transition-colors disabled:opacity-50"
                          >
                            {deactivate.isPending ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <PowerOff className="h-3.5 w-3.5" />
                            )}
                            Desativar
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
};

export default AdminAnnouncements;
