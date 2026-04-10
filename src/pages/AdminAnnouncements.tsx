import { useState, useEffect } from "react";
import { ShieldAlert, Save, Loader2, Megaphone, Power, PowerOff } from "lucide-react";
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
    <div className="min-h-screen bg-background">
      <DashboardHeader onMenuToggle={() => setSidebarOpen(!sidebarOpen)} />
      <DashboardSidebar mobileOpen={sidebarOpen} onMobileClose={() => setSidebarOpen(false)} />

      <main className="md:ml-20 pt-16 min-h-screen">
        <div className="p-4 md:p-6 max-w-2xl mx-auto space-y-6">
          {/* Title */}
          <div className="animate-fade-in">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-k2-cyan/10">
                <Megaphone className="h-6 w-6 text-k2-cyan" />
              </div>
              <div>
                <h1 className="text-xl md:text-2xl font-bold text-foreground">Gerenciar Comunicado</h1>
                <p className="text-sm text-muted-foreground">Letreiro informativo exibido no topo do dashboard.</p>
              </div>
            </div>
          </div>

          {!hasPermission ? (
            <div className="rounded-xl bg-card border border-border p-8 text-center animate-fade-in">
              <ShieldAlert className="h-12 w-12 text-destructive mx-auto mb-4" />
              <h2 className="text-lg font-bold text-card-foreground mb-2">Acesso restrito</h2>
              <p className="text-sm text-muted-foreground">
                Você não tem permissão para gerenciar os comunicados do letreiro.
              </p>
            </div>
          ) : isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              <form onSubmit={handleSubmit} className="space-y-6 animate-fade-in" style={{ animationDelay: "0.1s" }}>
                {/* Form Card */}
                <div className="rounded-xl bg-card border border-border p-6 space-y-5">
                  {/* Message */}
                  <div className="space-y-2">
                    <label htmlFor="message" className="text-sm font-medium text-card-foreground">
                      Mensagem
                    </label>
                    <textarea
                      id="message"
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      rows={4}
                      placeholder="Ex: Fila de atendimentos acima do normal..."
                      className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring resize-y"
                    />
                  </div>

                  {/* Level */}
                  <div className="space-y-2">
                    <label htmlFor="level" className="text-sm font-medium text-card-foreground">
                      Nível de impacto
                    </label>
                    <select
                      id="level"
                      value={level}
                      onChange={(e) => setLevel(e.target.value as "baixo" | "medio" | "alto")}
                      className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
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
                      className="h-4 w-4 rounded border-input text-primary focus:ring-ring"
                    />
                    <label htmlFor="active" className="text-sm font-medium text-card-foreground">
                      Este comunicado está ativo
                    </label>
                  </div>
                </div>

                {/* Preview */}
                {previewAnnouncement && (
                  <div className="space-y-2">
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">Pré-visualização</p>
                    <div className="rounded-lg overflow-hidden border border-border">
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
                  className="flex items-center gap-2 rounded-lg bg-primary px-6 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50"
                >
                  {upsert.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  Salvar comunicado
                </button>
              </form>

              {/* Lista de comunicados */}
              <div className="animate-fade-in" style={{ animationDelay: "0.2s" }}>
                <h2 className="text-lg font-bold text-foreground mb-3">Comunicados existentes</h2>
                {loadingAll ? (
                  <div className="flex items-center justify-center py-8">
                    <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                  </div>
                ) : allAnnouncements.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-4">Nenhum comunicado cadastrado.</p>
                ) : (
                  <div className="space-y-3">
                    {allAnnouncements.map((ann) => (
                      <div
                        key={ann.id}
                        className={`rounded-xl border p-4 flex items-start justify-between gap-3 transition-colors ${
                          ann.active
                            ? "bg-card border-k2-cyan/30"
                            : "bg-card/50 border-border opacity-70"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-xs font-medium">
                              {levelLabels[ann.level] ?? ann.level}
                            </span>
                            {ann.active ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-k2-cyan bg-k2-cyan/10 px-2 py-0.5 rounded-full">
                                <Power className="h-3 w-3" /> Ativo
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
                                <PowerOff className="h-3 w-3" /> Inativo
                              </span>
                            )}
                          </div>
                          <p className="text-sm text-card-foreground line-clamp-2">{ann.message}</p>
                          <p className="text-[11px] text-muted-foreground mt-1">
                            Criado em {new Date(ann.created_at).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                          </p>
                        </div>

                        {ann.active && canDeactivate(ann.created_by) && (
                          <button
                            onClick={() => handleDeactivate(ann.id)}
                            disabled={deactivate.isPending}
                            className="shrink-0 flex items-center gap-1.5 text-xs font-medium text-destructive hover:text-destructive/80 bg-destructive/10 hover:bg-destructive/20 px-3 py-1.5 rounded-lg transition-colors disabled:opacity-50"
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
