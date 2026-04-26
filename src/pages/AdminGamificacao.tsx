import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { gamificationService, type Mission } from "@/services/gamification";
import { useAuth } from "@/contexts/AuthContext";
import { Navigate } from "react-router-dom";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { toast } from "sonner";
import {
  Target, Plus, Pencil, Pause, Play, Trash2, Calendar,
  Sparkles, Trophy, Users as UsersIcon, Search,
} from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { emptyStateClass, primaryButtonClass, secondaryButtonClass, destructiveButtonClass } from "@/lib/theme";

const ICON_OPTIONS = [
  "target", "trophy", "zap", "rocket", "flame", "star",
  "wifi", "router", "cable", "antenna", "signal", "wrench",
  "graduation-cap", "shopping-cart", "heart-handshake", "award",
];

interface MissionFormState {
  id?: string;
  title: string;
  description: string;
  icon: string;
  points_reward: number;
  start_date: string;
  end_date: string;
  target_department: string;
  active: boolean;
}

const emptyForm: MissionFormState = {
  title: "",
  description: "",
  icon: "target",
  points_reward: 100,
  start_date: new Date().toISOString().slice(0, 10),
  end_date: "",
  target_department: "",
  active: true,
};

const AdminGamificacao = () => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState<"all" | "active" | "paused">("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<MissionFormState>(emptyForm);

  const missionsQuery = useQuery({
    queryKey: ["gam_admin_missions"],
    queryFn: () => gamificationService.listAllMissions(),
    staleTime: 30_000,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["gam_admin_missions"] });
    queryClient.invalidateQueries({ queryKey: ["gam_missions"] });
  };

  const createMut = useMutation({
    mutationFn: (input: MissionFormState) =>
      gamificationService.createMission({
        title: input.title,
        description: input.description,
        icon: input.icon,
        points_reward: input.points_reward,
        start_date: new Date(input.start_date).toISOString(),
        end_date: input.end_date ? new Date(input.end_date).toISOString() : null,
        target_department: input.target_department || null,
        active: input.active,
        created_by: user?.id ?? null,
      }),
    onSuccess: () => {
      toast.success("Missão criada com sucesso!");
      invalidate();
      setDialogOpen(false);
    },
    onError: (e: any) => toast.error(e.message ?? "Erro ao criar missão"),
  });

  const updateMut = useMutation({
    mutationFn: (input: MissionFormState) =>
      gamificationService.updateMission(input.id!, {
        title: input.title,
        description: input.description,
        icon: input.icon,
        points_reward: input.points_reward,
        start_date: new Date(input.start_date).toISOString(),
        end_date: input.end_date ? new Date(input.end_date).toISOString() : null,
        target_department: input.target_department || null,
        active: input.active,
      }),
    onSuccess: () => {
      toast.success("Missão atualizada!");
      invalidate();
      setDialogOpen(false);
    },
    onError: (e: any) => toast.error(e.message ?? "Erro ao atualizar missão"),
  });

  const toggleMut = useMutation({
    mutationFn: ({ id, active }: { id: string; active: boolean }) =>
      gamificationService.toggleMissionActive(id, active),
    onSuccess: (_d, vars) => {
      toast.success(vars.active ? "Missão ativada" : "Missão pausada");
      invalidate();
    },
    onError: (e: any) => toast.error(e.message ?? "Erro ao alterar status"),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => gamificationService.deleteMission(id),
    onSuccess: () => {
      toast.success("Missão removida");
      invalidate();
    },
    onError: (e: any) => toast.error(e.message ?? "Erro ao remover"),
  });

  const openCreate = () => {
    setForm(emptyForm);
    setDialogOpen(true);
  };

  const openEdit = (m: Mission) => {
    setForm({
      id: m.id,
      title: m.title,
      description: m.description,
      icon: m.icon || "target",
      points_reward: m.points_reward,
      start_date: m.start_date.slice(0, 10),
      end_date: m.end_date ? m.end_date.slice(0, 10) : "",
      target_department: (m as any).target_department ?? "",
      active: m.active,
    });
    setDialogOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.description.trim()) {
      toast.error("Preencha título e descrição");
      return;
    }
    if (form.id) updateMut.mutate(form);
    else createMut.mutate(form);
  };

  const filtered = useMemo(() => {
    const list = missionsQuery.data ?? [];
    return list.filter((m) => {
      if (filterStatus === "active" && !m.active) return false;
      if (filterStatus === "paused" && m.active) return false;
      if (search && !`${m.title} ${m.description}`.toLowerCase().includes(search.toLowerCase()))
        return false;
      return true;
    });
  }, [missionsQuery.data, search, filterStatus]);

  const stats = useMemo(() => {
    const list = missionsQuery.data ?? [];
    return {
      total: list.length,
      active: list.filter((m) => m.active).length,
      paused: list.filter((m) => !m.active).length,
      totalPoints: list.reduce((s, m) => s + (m.points_reward || 0), 0),
    };
  }, [missionsQuery.data]);

  // Apenas admin (depois de todos os hooks)
  if (user && user.role !== "admin") {
    return <Navigate to="/gamificacao" replace />;
  }

  return (
    <div className="min-h-screen bg-[#020617] text-foreground relative overflow-hidden">
      <div className="pointer-events-none fixed inset-0 z-0">
        <div className="absolute top-0 left-1/4 h-[500px] w-[500px] rounded-full bg-fuchsia-500/10 blur-[120px]" />
        <div className="absolute bottom-0 right-1/4 h-[500px] w-[500px] rounded-full bg-cyan-400/10 blur-[120px]" />
      </div>

      <DashboardHeader onMenuToggle={() => setMobileOpen((o) => !o)} />
      <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <main className="relative z-10 md:ml-16 pt-16 px-4 md:px-8 pb-12 max-w-7xl mx-auto">
        {/* Header */}
        <div className="mb-8 flex items-end justify-between flex-wrap gap-4">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <Target className="h-7 w-7 text-fuchsia-400 drop-shadow-[0_0_12px_rgba(217,70,239,0.6)]" />
              <h1 className="text-3xl md:text-4xl font-bold bg-gradient-to-r from-cyan-300 via-fuchsia-400 to-purple-400 bg-clip-text text-transparent">
                Admin · Missões
              </h1>
            </div>
            <p className="text-slate-400 text-sm">
              Crie, edite e pause missões com regras e recompensas em pontos.
            </p>
          </div>
          <Button
            onClick={openCreate}
            className={primaryButtonClass}
          >
            <Plus className="h-4 w-4 mr-2" /> Nova missão
          </Button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
          <StatCard icon={Target} label="Total" value={stats.total} color="text-cyan-300" />
          <StatCard icon={Play} label="Ativas" value={stats.active} color="text-emerald-300" />
          <StatCard icon={Pause} label="Pausadas" value={stats.paused} color="text-yellow-300" />
          <StatCard icon={Trophy} label="Pontos em jogo" value={stats.totalPoints} color="text-fuchsia-300" />
        </div>

        {/* Filtros */}
        <div className="flex items-center gap-3 mb-5 flex-wrap">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
            <Input
              placeholder="Buscar missão..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 bg-slate-900/60 border-white/10 text-slate-200"
            />
          </div>
          <Select value={filterStatus} onValueChange={(v) => setFilterStatus(v as any)}>
            <SelectTrigger className="w-40 bg-slate-900/60 border-white/10 text-slate-200">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas</SelectItem>
              <SelectItem value="active">Ativas</SelectItem>
              <SelectItem value="paused">Pausadas</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Lista */}
        {missionsQuery.isLoading && (
          <div className="text-slate-400">Carregando missões...</div>
        )}

        {!missionsQuery.isLoading && filtered.length === 0 && (
          <Card className={emptyStateClass}>
            <Target className="mx-auto h-12 w-12 text-slate-600 mb-3" />
            <div className="text-slate-400">Nenhuma missão encontrada.</div>
            <Button onClick={openCreate} variant="outline" className="mt-4 border-fuchsia-500/40 text-fuchsia-300 hover:bg-fuchsia-500/10">
              <Plus className="h-4 w-4 mr-2" /> Criar a primeira
            </Button>
          </Card>
        )}

        <div className="grid md:grid-cols-2 gap-4">
          {filtered.map((m) => (
            <Card
              key={m.id}
              className={`p-5 backdrop-blur transition-all border ${
                m.active
                  ? "bg-gradient-to-br from-slate-900/80 to-cyan-900/10 border-cyan-500/20 hover:border-cyan-400/40"
                  : "bg-slate-900/40 border-white/5 opacity-70"
              }`}
            >
              <div className="flex items-start gap-3">
                <div className="h-11 w-11 rounded-lg bg-gradient-to-br from-fuchsia-500/20 to-cyan-500/20 border border-fuchsia-500/30 flex items-center justify-center shrink-0">
                  <Sparkles className="h-5 w-5 text-fuchsia-300" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2 mb-1 flex-wrap">
                    <h3 className="font-semibold text-white truncate">{m.title}</h3>
                    <div className="flex items-center gap-2">
                      <Badge className="bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/30 font-mono">
                        +{m.points_reward}
                      </Badge>
                      {m.active ? (
                        <Badge className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
                          <span className="mr-1.5 h-1.5 w-1.5 rounded-full bg-emerald-300 animate-pulse" />
                          ativa
                        </Badge>
                      ) : (
                        <Badge className="bg-slate-700/50 border border-slate-600/50 text-slate-400">
                          <span className="mr-1.5 h-1.5 w-1.5 rounded-full bg-slate-400" />
                          pausada
                        </Badge>
                      )}
                    </div>
                  </div>
                  <p className="text-sm text-slate-400 mb-3 line-clamp-2">{m.description}</p>
                  <div className="flex items-center gap-3 text-xs text-slate-500 flex-wrap">
                    <span className="flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      {format(new Date(m.start_date), "dd/MM/yy", { locale: ptBR })}
                      {m.end_date && (
                        <> → {format(new Date(m.end_date), "dd/MM/yy", { locale: ptBR })}</>
                      )}
                    </span>
                    {(m as any).target_department && (
                      <span className="flex items-center gap-1">
                        <UsersIcon className="h-3 w-3" />
                        {(m as any).target_department}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 mt-4 pt-4 border-t border-white/5">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => openEdit(m)}
                  className={secondaryButtonClass + " border-cyan-500/30 text-cyan-300"}
                >
                  <Pencil className="h-3.5 w-3.5 mr-1.5" /> Editar
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => toggleMut.mutate({ id: m.id, active: !m.active })}
                  className={
                    m.active
                      ? "border border-slate-600/50 bg-slate-700/50 text-slate-400 hover:bg-slate-700"
                      : "bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20"
                  }
                >
                  {m.active ? (
                    <><Pause className="h-3.5 w-3.5 mr-1.5" /> Pausar</>
                  ) : (
                    <><Play className="h-3.5 w-3.5 mr-1.5" /> Ativar</>
                  )}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (confirm("Remover esta missão? Esta ação é definitiva.")) {
                      deleteMut.mutate(m.id);
                    }
                  }}
                  className={destructiveButtonClass + " ml-auto px-3"}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      </main>

      {/* Dialog Criar/Editar */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl bg-slate-950 border-purple-500/30 max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-white">
              {form.id ? "Editar missão" : "Nova missão"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <Label>Título</Label>
              <Input
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Ex: Bater meta de 50 instalações na semana"
                required
              />
            </div>
            <div>
              <Label>Descrição / Regra de conclusão</Label>
              <Textarea
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                rows={3}
                placeholder="Como o colaborador completa esta missão? Descreva critérios claros."
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Recompensa (pontos)</Label>
                <Input
                  type="number"
                  min={0}
                  value={form.points_reward}
                  onChange={(e) => setForm({ ...form, points_reward: parseInt(e.target.value) || 0 })}
                />
              </div>
              <div>
                <Label>Ícone</Label>
                <Select value={form.icon} onValueChange={(v) => setForm({ ...form, icon: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ICON_OPTIONS.map((i) => (
                      <SelectItem key={i} value={i}>{i}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label>Início</Label>
                <Input
                  type="date"
                  value={form.start_date}
                  onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                  required
                />
              </div>
              <div>
                <Label>Fim (opcional)</Label>
                <Input
                  type="date"
                  value={form.end_date}
                  onChange={(e) => setForm({ ...form, end_date: e.target.value })}
                />
              </div>
            </div>
            <div>
              <Label>Departamento alvo (opcional)</Label>
              <Input
                value={form.target_department}
                onChange={(e) => setForm({ ...form, target_department: e.target.value })}
                placeholder="Ex: Comercial, Suporte... (em branco = todos)"
              />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-white/10 p-3 bg-slate-900/40">
              <div>
                <div className="text-sm text-white font-medium">Missão ativa</div>
                <div className="text-xs text-slate-400">Desativar = pausar (não aparece para os usuários)</div>
              </div>
              <Switch
                checked={form.active}
                onCheckedChange={(v) => setForm({ ...form, active: v })}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setDialogOpen(false)}>
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={createMut.isPending || updateMut.isPending}
                className={primaryButtonClass}
              >
                {form.id ? "Salvar alterações" : "Criar missão"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

const StatCard = ({ icon: Icon, label, value, color }: any) => (
  <Card className="p-4 bg-slate-900/60 border-white/10 backdrop-blur">
    <div className="flex items-center justify-between mb-1">
      <Icon className={`h-4 w-4 ${color}`} />
      <span className="text-xs text-slate-500 uppercase tracking-wider">{label}</span>
    </div>
    <div className="text-2xl font-bold text-white font-mono">{value}</div>
  </Card>
);

export default AdminGamificacao;
