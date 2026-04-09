import { useState, useEffect } from "react";
import { ShieldAlert, Save, Loader2, Megaphone } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useActiveAnnouncement, useUpsertAnnouncement } from "@/hooks/useAnnouncement";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import AnnouncementTicker from "@/components/AnnouncementTicker";

const AdminAnnouncements = () => {
  const { user } = useAuth();
  const hasPermission = user?.permissions?.includes("announcements");

  const { data: activeAnnouncement, isLoading } = useActiveAnnouncement();
  const upsert = useUpsertAnnouncement();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [level, setLevel] = useState<"baixo" | "medio" | "alto">("baixo");
  const [active, setActive] = useState(true);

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

  // Preview do announcement em tempo real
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
          )}
        </div>
      </main>
    </div>
  );
};

export default AdminAnnouncements;
