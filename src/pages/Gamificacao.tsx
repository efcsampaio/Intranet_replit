import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useGamificationDashboard } from "@/hooks/useGamification";
import { useAuth } from "@/contexts/AuthContext";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import MissionBoard from "@/components/Gamificacao/MissionBoard";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Trophy, Crown, Medal, Flame, Sparkles, Rocket, Target, Zap, Star,
  TrendingUp, Award, Gift, History, Users as UsersIcon, ShoppingCart,
  Wrench, GraduationCap, HeartHandshake, ThumbsUp, Sparkle, Settings,
} from "lucide-react";
import * as LucideIcons from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";

const sourceIcons: Record<string, any> = {
  venda: ShoppingCart,
  instalacao: Wrench,
  curso: GraduationCap,
  missao: Target,
  kudos: HeartHandshake,
  avaliacao_lider: Star,
  retencao: ThumbsUp,
  manual: Sparkle,
  resgate: Gift,
  bonus_mensal: Trophy,
};

const sourceLabels: Record<string, string> = {
  venda: "Venda",
  instalacao: "Instalação",
  curso: "Curso",
  missao: "Missão",
  kudos: "Kudos",
  avaliacao_lider: "Avaliação do líder",
  retencao: "Retenção",
  manual: "Bônus manual",
  resgate: "Resgate de prêmio",
  bonus_mensal: "Bônus mensal",
};

const tierColors: Record<string, string> = {
  bronze: "from-orange-700 to-orange-500",
  prata: "from-slate-400 to-slate-300",
  ouro: "from-yellow-500 to-amber-300",
  platina: "from-cyan-400 to-blue-300",
  diamante: "from-fuchsia-500 via-cyan-400 to-purple-500",
};

// Níveis simples baseados em pontos totais
const computeLevel = (total: number) => {
  const level = Math.max(1, Math.floor(Math.sqrt(total / 50)) + 1);
  const currentLevelMin = ((level - 1) ** 2) * 50;
  const nextLevelMin = (level ** 2) * 50;
  const progress = ((total - currentLevelMin) / (nextLevelMin - currentLevelMin)) * 100;
  return { level, currentLevelMin, nextLevelMin, progress: Math.min(100, Math.max(0, progress)) };
};

const Gamificacao = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { total, monthly, ranking, missions, history, badges, myBadges, year, month } =
    useGamificationDashboard();

  const totalPoints = total.data ?? 0;
  const monthPoints = monthly.data ?? 0;
  const levelInfo = useMemo(() => computeLevel(totalPoints), [totalPoints]);

  const myRanking = ranking.data?.find((r) => r.user_id === user?.id);
  const top10 = (ranking.data ?? []).filter((r) => r.rank <= 10).slice(0, 10);
  const podium = top10.slice(0, 3);
  const rest = top10.slice(3);

  const earnedBadgeIds = new Set((myBadges.data ?? []).map((b: any) => b.badge?.id));
  const allBadges = badges.data ?? [];

  return (
    <div className="min-h-screen bg-k2-dark text-foreground relative overflow-hidden">
      {/* Background animado neon */}
      <div className="pointer-events-none fixed inset-0 z-0">
        <div className="absolute top-0 left-1/4 h-[500px] w-[500px] rounded-full bg-k2-cyan/10 blur-[120px] animate-pulse" />
        <div className="absolute bottom-0 right-1/4 h-[500px] w-[500px] rounded-full bg-k2-lime/10 blur-[120px] animate-pulse" style={{ animationDelay: "2s" }} />
        <div className="absolute top-1/2 left-1/2 h-[400px] w-[400px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-k2-green/10 blur-[100px]" />
      </div>

      <DashboardHeader onMenuToggle={() => setMobileOpen((o) => !o)} />
      <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />

      <main className="relative z-10 md:pl-20 pt-16 px-3 sm:px-4 md:px-8 pb-12 w-full max-w-[1500px] mx-auto">
        {/* HERO */}
        <div className="mb-8 relative flex items-end justify-between flex-wrap gap-4">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <div className="relative">
                <Trophy className="h-7 w-7 text-yellow-400 drop-shadow-[0_0_12px_rgba(250,204,21,0.6)]" />
              </div>
              <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold bg-gradient-to-r from-k2-lime via-k2-cyan to-k2-teal bg-clip-text text-transparent">
                Arena de Performance
              </h1>
            </div>
            <p className="text-slate-400 text-sm">
              Conquiste pontos, suba no ranking e desbloqueie recompensas 🚀
            </p>
          </div>
          {user?.role === "admin" && (
            <Button
              onClick={() => navigate("/gamificacao/admin")}
              variant="outline"
              className="border-fuchsia-500/40 text-fuchsia-300 hover:bg-fuchsia-500/10"
            >
              <Settings className="h-4 w-4 mr-2" /> Admin · Missões
            </Button>
          )}
        </div>

        {/* TABULEIRO LÚDICO */}
        <div className="mb-8">
          <MissionBoard totalPoints={totalPoints} />
        </div>

        {/* CARDS de KPI */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <KpiCard
            icon={Zap}
            label="Pontos do mês"
            value={monthPoints}
            gradient="from-fuchsia-500/20 to-purple-600/10"
            border="border-fuchsia-500/30"
            glow="shadow-[0_0_30px_-5px_rgba(217,70,239,0.4)]"
            iconColor="text-fuchsia-400"
          />
          <KpiCard
            icon={TrendingUp}
            label="Total acumulado"
            value={totalPoints}
            gradient="from-cyan-400/20 to-blue-600/10"
            border="border-cyan-400/30"
            glow="shadow-[0_0_30px_-5px_rgba(34,211,238,0.4)]"
            iconColor="text-cyan-300"
          />
          <KpiCard
            icon={Crown}
            label="Sua posição"
            value={myRanking ? `#${myRanking.rank}` : "—"}
            gradient="from-yellow-500/20 to-amber-600/10"
            border="border-yellow-400/30"
            glow="shadow-[0_0_30px_-5px_rgba(250,204,21,0.4)]"
            iconColor="text-yellow-300"
          />
          <KpiCard
            icon={Award}
            label="Conquistas"
            value={`${earnedBadgeIds.size}/${allBadges.length}`}
            gradient="from-emerald-500/20 to-teal-600/10"
            border="border-emerald-400/30"
            glow="shadow-[0_0_30px_-5px_rgba(16,185,129,0.4)]"
            iconColor="text-emerald-300"
          />
        </div>

        {/* NÍVEL */}
        <Card className="mb-8 p-6 bg-gradient-to-br from-slate-900/80 via-slate-900/60 to-purple-900/30 border-purple-500/30 backdrop-blur shadow-[0_0_40px_-10px_rgba(168,85,247,0.4)]">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3">
              <div className="relative">
                <div className="h-14 w-14 rounded-full bg-gradient-to-br from-fuchsia-500 to-cyan-400 flex items-center justify-center text-white font-bold text-xl shadow-[0_0_20px_rgba(217,70,239,0.5)]">
                  {levelInfo.level}
                </div>
                <Sparkles className="absolute -top-1 -right-1 h-4 w-4 text-yellow-300 animate-pulse" />
              </div>
              <div>
                <div className="text-xs text-slate-400 uppercase tracking-wider">Nível atual</div>
                <div className="text-xl font-bold text-white">Lv. {levelInfo.level}</div>
              </div>
            </div>
            <div className="text-right text-sm">
              <div className="text-slate-400">Próximo nível</div>
              <div className="text-cyan-300 font-mono font-bold">
                {totalPoints} / {levelInfo.nextLevelMin} pts
              </div>
            </div>
          </div>
          <div className="relative h-3 bg-slate-800/50 rounded-full overflow-hidden">
            <div
              className="absolute inset-y-0 left-0 bg-gradient-to-r from-fuchsia-500 via-purple-500 to-cyan-400 rounded-full transition-all shadow-[0_0_10px_rgba(217,70,239,0.6)]"
              style={{ width: `${levelInfo.progress}%` }}
            />
          </div>
        </Card>

        {/* TABS */}
        <Tabs defaultValue="ranking" className="space-y-6">
          <TabsList className="bg-slate-900/60 border border-white/5 backdrop-blur p-1">
            <TabsTrigger value="ranking" className="data-[state=active]:bg-gradient-to-r data-[state=active]:from-fuchsia-500/20 data-[state=active]:to-cyan-500/20 data-[state=active]:text-white">
              <Trophy className="h-4 w-4 mr-2" /> Ranking
            </TabsTrigger>
            <TabsTrigger value="missoes" className="data-[state=active]:bg-gradient-to-r data-[state=active]:from-fuchsia-500/20 data-[state=active]:to-cyan-500/20 data-[state=active]:text-white">
              <Target className="h-4 w-4 mr-2" /> Missões
            </TabsTrigger>
            <TabsTrigger value="conquistas" className="data-[state=active]:bg-gradient-to-r data-[state=active]:from-fuchsia-500/20 data-[state=active]:to-cyan-500/20 data-[state=active]:text-white">
              <Award className="h-4 w-4 mr-2" /> Conquistas
            </TabsTrigger>
            <TabsTrigger value="extrato" className="data-[state=active]:bg-gradient-to-r data-[state=active]:from-fuchsia-500/20 data-[state=active]:to-cyan-500/20 data-[state=active]:text-white">
              <History className="h-4 w-4 mr-2" /> Histórico
            </TabsTrigger>
          </TabsList>

          {/* RANKING */}
          <TabsContent value="ranking" className="space-y-6">
            <div className="text-xs text-slate-400 uppercase tracking-wider">
              Top 10 — {format(new Date(year, month - 1), "MMMM 'de' yyyy", { locale: ptBR })}
            </div>

            {/* Pódio */}
            {podium.length > 0 && (
              <div className="grid grid-cols-3 gap-3 md:gap-6 mb-2">
                {[podium[1], podium[0], podium[2]].filter(Boolean).map((entry, idx) => {
                  const positions = [
                    { rank: 2, height: "h-32 md:h-40", color: "from-slate-300 to-slate-500", icon: Medal, glow: "shadow-[0_0_30px_rgba(148,163,184,0.5)]" },
                    { rank: 1, height: "h-40 md:h-52", color: "from-yellow-300 to-amber-500", icon: Crown, glow: "shadow-[0_0_40px_rgba(250,204,21,0.6)]" },
                    { rank: 3, height: "h-28 md:h-32", color: "from-orange-400 to-orange-700", icon: Medal, glow: "shadow-[0_0_30px_rgba(249,115,22,0.5)]" },
                  ];
                  const pos = positions[idx];
                  const Icon = pos.icon;
                  const isMe = entry.user_id === user?.id;
                  return (
                    <div key={entry.user_id} className="flex flex-col items-center">
                      <div className="text-center mb-2 px-1">
                        <div className={`mx-auto mb-2 h-12 w-12 md:h-16 md:w-16 rounded-full bg-gradient-to-br ${pos.color} flex items-center justify-center font-bold text-white shadow-lg ${pos.glow}`}>
                          {entry.name.charAt(0).toUpperCase()}
                        </div>
                        <div className={`text-xs md:text-sm font-semibold truncate max-w-[100px] mx-auto ${isMe ? "text-cyan-300" : "text-white"}`}>
                          {entry.name.split(" ")[0]}
                        </div>
                        <div className="text-[10px] md:text-xs text-slate-400 font-mono">{entry.total_points} pts</div>
                      </div>
                      <div className={`w-full ${pos.height} rounded-t-xl bg-gradient-to-b ${pos.color} ${pos.glow} flex items-start justify-center pt-3 relative overflow-hidden`}>
                        <div className="absolute inset-0 bg-gradient-to-b from-white/20 to-transparent" />
                        <Icon className="h-6 w-6 md:h-8 md:w-8 text-white relative z-10 drop-shadow" />
                        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 text-2xl md:text-4xl font-black text-white/90 drop-shadow-[0_2px_4px_rgba(0,0,0,0.5)]">
                          {pos.rank}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Lista 4-10 */}
            <Card className="bg-slate-900/40 border-white/5 backdrop-blur divide-y divide-white/5">
              {rest.length === 0 && podium.length === 0 && (
                <div className="p-8 text-center text-slate-400">
                  Ainda não há pontuação neste mês. Seja o primeiro! 🚀
                </div>
              )}
              {rest.map((entry) => {
                const isMe = entry.user_id === user?.id;
                return (
                  <div
                    key={entry.user_id}
                    className={`flex items-center gap-4 p-4 transition-colors ${isMe ? "bg-cyan-500/10" : "hover:bg-white/5"}`}
                  >
                    <div className={`w-8 text-center font-mono font-bold ${isMe ? "text-cyan-300" : "text-slate-500"}`}>
                      #{entry.rank}
                    </div>
                    <div className="h-10 w-10 rounded-full bg-gradient-to-br from-purple-500 to-cyan-500 flex items-center justify-center text-white font-semibold">
                      {entry.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className={`font-medium truncate ${isMe ? "text-cyan-200" : "text-white"}`}>
                        {entry.name} {isMe && <span className="text-xs text-cyan-400">(você)</span>}
                      </div>
                      <div className="text-xs text-slate-400 truncate">
                        {entry.team_name || entry.department || "—"}
                      </div>
                    </div>
                    <div className="font-mono font-bold text-fuchsia-300">{entry.total_points} pts</div>
                  </div>
                );
              })}
            </Card>

            {/* Posição própria fora do top 10 */}
            {myRanking && myRanking.rank > 10 && (
              <Card className="p-4 bg-cyan-500/10 border-cyan-400/30 backdrop-blur flex items-center gap-4">
                <div className="font-mono font-bold text-cyan-300">#{myRanking.rank}</div>
                <div className="h-10 w-10 rounded-full bg-gradient-to-br from-cyan-500 to-fuchsia-500 flex items-center justify-center text-white font-semibold">
                  {myRanking.name.charAt(0).toUpperCase()}
                </div>
                <div className="flex-1">
                  <div className="text-cyan-200 font-medium">Sua posição atual</div>
                  <div className="text-xs text-slate-400">Continue subindo no ranking 💪</div>
                </div>
                <div className="font-mono font-bold text-fuchsia-300">{myRanking.total_points} pts</div>
              </Card>
            )}
          </TabsContent>

          {/* MISSÕES */}
          <TabsContent value="missoes" className="space-y-4">
            {missions.isLoading && <div className="text-slate-400">Carregando missões...</div>}
            {!missions.isLoading && (missions.data?.length ?? 0) === 0 && (
              <Card className="p-8 text-center bg-slate-900/40 border-white/5 backdrop-blur">
                <Target className="mx-auto h-12 w-12 text-slate-600 mb-3" />
                <div className="text-slate-400">Nenhuma missão ativa no momento.</div>
                <div className="text-xs text-slate-500 mt-1">Aguarde novos desafios em breve! 🎯</div>
              </Card>
            )}
            <div className="grid md:grid-cols-2 gap-4">
              {(missions.data ?? []).map((mission) => {
                const Icon = (LucideIcons as any)[
                  mission.icon.split("-").map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join("")
                ] || Target;
                return (
                  <Card
                    key={mission.id}
                    className="p-5 bg-gradient-to-br from-slate-900/80 to-purple-900/20 border-purple-500/20 backdrop-blur hover:border-fuchsia-500/40 transition-all group"
                  >
                    <div className="flex items-start gap-4">
                      <div className="h-12 w-12 rounded-lg bg-gradient-to-br from-fuchsia-500/20 to-cyan-500/20 border border-fuchsia-500/30 flex items-center justify-center group-hover:scale-110 transition-transform">
                        <Icon className="h-6 w-6 text-fuchsia-300" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <h3 className="font-semibold text-white truncate">{mission.title}</h3>
                          <Badge className="bg-fuchsia-500/20 text-fuchsia-300 border-fuchsia-500/30 font-mono shrink-0">
                            +{mission.points_reward}
                          </Badge>
                        </div>
                        <p className="text-sm text-slate-400 mb-3 line-clamp-2">{mission.description}</p>
                        {mission.end_date && (
                          <div className="text-xs text-slate-500">
                            ⏱ Até {format(new Date(mission.end_date), "dd/MM/yyyy", { locale: ptBR })}
                          </div>
                        )}
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          </TabsContent>

          {/* CONQUISTAS */}
          <TabsContent value="conquistas">
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
              {allBadges.map((badge) => {
                const earned = earnedBadgeIds.has(badge.id);
                const Icon = (LucideIcons as any)[
                  badge.icon.split("-").map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join("")
                ] || Award;
                return (
                  <Card
                    key={badge.id}
                    className={`p-4 text-center backdrop-blur transition-all ${
                      earned
                        ? "bg-slate-900/60 border-white/10 hover:scale-105"
                        : "bg-slate-900/30 border-white/5 opacity-50"
                    }`}
                  >
                    <div
                      className={`mx-auto mb-3 h-16 w-16 rounded-full flex items-center justify-center ${
                        earned
                          ? `bg-gradient-to-br ${tierColors[badge.tier]} shadow-[0_0_20px_rgba(168,85,247,0.4)]`
                          : "bg-slate-800 border border-slate-700"
                      }`}
                    >
                      <Icon className={`h-8 w-8 ${earned ? "text-white" : "text-slate-600"}`} />
                    </div>
                    <div className={`font-semibold text-sm mb-1 ${earned ? "text-white" : "text-slate-500"}`}>
                      {badge.name}
                    </div>
                    <div className="text-xs text-slate-400 line-clamp-2">{badge.description}</div>
                    <Badge
                      variant="outline"
                      className={`mt-2 text-[10px] uppercase border-white/10 ${earned ? "text-yellow-300" : "text-slate-600"}`}
                    >
                      {badge.tier}
                    </Badge>
                  </Card>
                );
              })}
            </div>
          </TabsContent>

          {/* EXTRATO */}
          <TabsContent value="extrato">
            <Card className="bg-slate-900/40 border-white/5 backdrop-blur divide-y divide-white/5">
              {(history.data?.length ?? 0) === 0 && (
                <div className="p-8 text-center text-slate-400">
                  Você ainda não tem movimentações de pontos.
                </div>
              )}
              {(history.data ?? []).map((entry) => {
                const Icon = sourceIcons[entry.source] ?? Sparkle;
                const positive = entry.points >= 0;
                return (
                  <div key={entry.id} className="flex items-center gap-4 p-4">
                    <div className={`h-10 w-10 rounded-lg flex items-center justify-center ${
                      positive ? "bg-emerald-500/10 text-emerald-300" : "bg-red-500/10 text-red-300"
                    }`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-white truncate">{entry.description}</div>
                      <div className="text-xs text-slate-500">
                        {sourceLabels[entry.source]} •{" "}
                        {format(new Date(entry.created_at), "dd/MM/yyyy HH:mm", { locale: ptBR })}
                      </div>
                    </div>
                    <div className={`font-mono font-bold ${positive ? "text-emerald-300" : "text-red-300"}`}>
                      {positive ? "+" : ""}{entry.points}
                    </div>
                  </div>
                );
              })}
            </Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
};

const KpiCard = ({
  icon: Icon, label, value, gradient, border, glow, iconColor,
}: any) => (
  <Card className={`p-4 bg-gradient-to-br ${gradient} ${border} backdrop-blur ${glow}`}>
    <div className="flex items-center justify-between mb-2">
      <Icon className={`h-5 w-5 ${iconColor}`} />
    </div>
    <div className="text-2xl md:text-3xl font-bold text-white font-mono">{value}</div>
    <div className="text-xs text-slate-400 mt-1">{label}</div>
  </Card>
);

export default Gamificacao;
