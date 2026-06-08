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
import { emptyStateClass, progressTrackClass, progressFillClass, primaryButtonClass } from "@/lib/theme";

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
  bronze: "from-k2-orange to-k2-lime",
  prata: "from-muted-foreground to-border",
  ouro: "from-k2-lime to-k2-orange",
  platina: "from-k2-cyan to-k2-teal",
  diamante: "from-k2-lime via-k2-cyan to-k2-green",
};

// Níveis simples baseados em pontos totais
const computeLevel = (total: number) => {
  const level = Math.max(1, Math.floor(Math.sqrt(total / 50)) + 1);
  const currentLevelMin = ((level - 1) ** 2) * 50;
  const nextLevelMin = (level ** 2) * 50;
  const progress = ((total - currentLevelMin) / (nextLevelMin - currentLevelMin)) * 100;
  return { level, currentLevelMin, nextLevelMin, progress: Math.min(100, Math.max(0, progress)) };
};

const Gamificacao = ({ embedded = false }: { embedded?: boolean } = {}) => {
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

  const body = (
    <>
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
              className={primaryButtonClass}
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
            gradient="from-k2-header/95 to-k2-header/80"
            border="border-k2-lime/40"
            glow="shadow-lg"
            iconColor="text-k2-lime"
            accent="bg-k2-lime/15 border-k2-lime/30"
          />
          <KpiCard
            icon={TrendingUp}
            label="Total acumulado"
            value={totalPoints}
            gradient="from-k2-header/95 to-k2-header/80"
            border="border-k2-cyan/40"
            glow="shadow-lg"
            iconColor="text-k2-cyan"
            accent="bg-k2-cyan/15 border-k2-cyan/30"
          />
          <KpiCard
            icon={Crown}
            label="Sua posição"
            value={myRanking ? `#${myRanking.rank}` : "—"}
            gradient="from-k2-header/95 to-k2-header/80"
            border="border-k2-orange/40"
            glow="shadow-lg"
            iconColor="text-k2-orange"
            accent="bg-k2-orange/15 border-k2-orange/30"
          />
          <KpiCard
            icon={Award}
            label="Conquistas"
            value={`${earnedBadgeIds.size}/${allBadges.length}`}
            gradient="from-k2-header/95 to-k2-header/80"
            border="border-k2-green/40"
            glow="shadow-lg"
            iconColor="text-k2-green"
            accent="bg-k2-green/15 border-k2-green/30"
          />
        </div>

        {/* NÍVEL */}
        <Card className="mb-8 p-6 bg-k2-header/95 border-k2-cyan/30 backdrop-blur shadow-lg">
          <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
            <div className="flex items-center gap-4">
              <div className="relative">
                <div className="h-16 w-16 rounded-2xl bg-gradient-to-br from-k2-lime via-k2-cyan to-k2-green flex items-center justify-center text-primary-foreground font-black text-2xl shadow-md">
                  {levelInfo.level}
                </div>
                <Sparkles className="absolute -top-1 -right-1 h-4 w-4 text-k2-lime animate-pulse" />
              </div>
              <div>
                <div className="text-[11px] text-muted-foreground uppercase tracking-wider font-medium">Nível atual</div>
                <div className="text-2xl font-bold text-primary-foreground leading-tight">Nível {levelInfo.level}</div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  <span className="text-k2-cyan font-mono font-semibold">{Math.round(levelInfo.progress)}%</span> até o próximo nível
                </div>
              </div>
            </div>
            <div className="text-right text-sm">
              <div className="text-[11px] text-muted-foreground uppercase tracking-wider font-medium">Próximo nível</div>
              <div className="font-mono">
                <span className="text-k2-lime font-bold text-lg">{totalPoints}</span>
                <span className="text-muted-foreground"> / </span>
                <span className="text-k2-cyan font-bold text-lg">{levelInfo.nextLevelMin}</span>
                <span className="text-muted-foreground text-xs"> pts</span>
              </div>
            </div>
          </div>
          <div className={progressTrackClass}>
            <div
              className={`${progressFillClass} from-k2-lime via-k2-cyan to-k2-green text-k2-cyan`}
              style={{ width: `${levelInfo.progress}%` }}
            />
          </div>
        </Card>

        {/* TABS */}
        <Tabs defaultValue="ranking" className="space-y-6">
          <TabsList className="bg-k2-header/70 border border-k2-cyan/15 backdrop-blur p-1">
            <TabsTrigger value="ranking" className="text-slate-300 data-[state=active]:bg-k2-cyan data-[state=active]:text-k2-header data-[state=active]:shadow-md data-[state=active]:font-semibold">
              <Trophy className="h-4 w-4 mr-2" /> Ranking
            </TabsTrigger>
            <TabsTrigger value="missoes" className="text-slate-300 data-[state=active]:bg-k2-cyan data-[state=active]:text-k2-header data-[state=active]:shadow-md data-[state=active]:font-semibold">
              <Target className="h-4 w-4 mr-2" /> Missões
            </TabsTrigger>
            <TabsTrigger value="conquistas" className="text-slate-300 data-[state=active]:bg-k2-cyan data-[state=active]:text-k2-header data-[state=active]:shadow-md data-[state=active]:font-semibold">
              <Award className="h-4 w-4 mr-2" /> Conquistas
            </TabsTrigger>
            <TabsTrigger value="extrato" className="text-slate-300 data-[state=active]:bg-k2-cyan data-[state=active]:text-k2-header data-[state=active]:shadow-md data-[state=active]:font-semibold">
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
                    { rank: 2, medal: "🥈", height: "h-32 md:h-40", color: "from-cyan-400/80 to-slate-700", icon: Medal, glow: "shadow-[0_0_20px_rgba(34,211,238,0.15)]" },
                    { rank: 1, medal: "🥇", height: "h-40 md:h-52", color: "from-amber-300/90 to-amber-700", icon: Crown, glow: "shadow-[0_0_20px_rgba(251,191,36,0.15)]" },
                    { rank: 3, medal: "🥉", height: "h-28 md:h-32", color: "from-orange-400/85 to-orange-800", icon: Medal, glow: "shadow-[0_0_20px_rgba(249,115,22,0.15)]" },
                  ];
                  const pos = positions[idx];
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
                          <span className="relative z-10 text-2xl md:text-3xl drop-shadow">{pos.medal}</span>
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
                    className={`flex items-center gap-4 p-4 transition-colors ${isMe ? "bg-k2-cyan/10" : "hover:bg-k2-cyan/5"}`}
                  >
                    <div className={`w-8 text-center font-mono font-bold ${isMe ? "text-k2-cyan" : "text-muted-foreground"}`}>
                      #{entry.rank}
                    </div>
                    <div className="h-10 w-10 rounded-full bg-gradient-to-br from-k2-cyan to-k2-green flex items-center justify-center text-primary-foreground font-semibold">
                      {entry.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className={`font-medium truncate ${isMe ? "text-k2-cyan" : "text-primary-foreground"}`}>
                        {entry.name} {isMe && <span className="text-xs text-k2-cyan">(você)</span>}
                      </div>
                      <div className="text-xs text-muted-foreground truncate">
                        {entry.team_name || entry.department || "—"}
                      </div>
                    </div>
                    <div className="font-mono font-bold text-k2-lime">{entry.total_points} pts</div>
                  </div>
                );
              })}
            </Card>

            {/* Posição própria fora do top 10 */}
            {myRanking && myRanking.rank > 10 && (
              <Card className="p-4 bg-k2-cyan/10 border-k2-cyan/30 backdrop-blur flex items-center gap-4">
                <div className="font-mono font-bold text-k2-cyan">#{myRanking.rank}</div>
                <div className="h-10 w-10 rounded-full bg-gradient-to-br from-k2-cyan to-k2-green flex items-center justify-center text-primary-foreground font-semibold">
                  {myRanking.name.charAt(0).toUpperCase()}
                </div>
                <div className="flex-1">
                  <div className="text-k2-cyan font-medium">Sua posição atual</div>
                  <div className="text-xs text-muted-foreground">Continue subindo no ranking 💪</div>
                </div>
                <div className="font-mono font-bold text-k2-lime">{myRanking.total_points} pts</div>
              </Card>
            )}
          </TabsContent>

          {/* MISSÕES */}
          <TabsContent value="missoes" className="space-y-4">
            {missions.isLoading && <div className="text-slate-400">Carregando missões...</div>}
            {!missions.isLoading && (missions.data?.length ?? 0) === 0 && (
              <Card className={emptyStateClass}>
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
                    className="p-5 bg-gradient-to-br from-k2-header/85 to-k2-emerald/15 border-k2-cyan/20 backdrop-blur hover:border-k2-cyan/50 transition-all group"
                  >
                    <div className="flex items-start gap-4">
                      <div className="h-12 w-12 rounded-lg bg-gradient-to-br from-k2-lime/20 to-k2-cyan/20 border border-k2-cyan/30 flex items-center justify-center group-hover:scale-110 transition-transform">
                        <Icon className="h-6 w-6 text-k2-cyan" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <h3 className="font-semibold text-primary-foreground truncate">{mission.title}</h3>
                          <Badge className="bg-k2-lime/20 text-k2-lime border-k2-lime/30 font-mono shrink-0">
                            +{mission.points_reward}
                          </Badge>
                        </div>
                        <p className="text-sm text-muted-foreground mb-3 line-clamp-2">{mission.description}</p>
                        {mission.end_date && (
                          <div className="text-xs text-muted-foreground">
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
                        ? "bg-k2-header/70 border-k2-cyan/15 hover:scale-105"
                        : "bg-k2-header/30 border-k2-cyan/5 opacity-50"
                    }`}
                  >
                    <div
                      className={`mx-auto mb-3 h-16 w-16 rounded-full flex items-center justify-center ${
                        earned
                          ? `bg-gradient-to-br ${tierColors[badge.tier]} shadow-md`
                          : "bg-k2-city-building-b border border-k2-city-building-a"
                      }`}
                    >
                      <Icon className={`h-8 w-8 ${earned ? "text-primary-foreground" : "text-muted-foreground"}`} />
                    </div>
                    <div className={`font-semibold text-sm mb-1 ${earned ? "text-primary-foreground" : "text-muted-foreground"}`}>
                      {badge.name}
                    </div>
                    <div className="text-xs text-muted-foreground line-clamp-2">{badge.description}</div>
                    <Badge
                      variant="outline"
                      className={`mt-2 text-[10px] uppercase border-k2-cyan/15 ${earned ? "text-k2-lime" : "text-muted-foreground"}`}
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
            <Card className="bg-k2-header/60 border-k2-cyan/10 backdrop-blur divide-y divide-k2-cyan/10">
              {(history.data?.length ?? 0) === 0 && (
                <div className={emptyStateClass}>
                  <p className="text-sm font-medium text-slate-300">Sem movimentações</p>
                  <p className="text-xs text-slate-500 mt-1">Você ainda não tem movimentações de pontos.</p>
                </div>
              )}
              {(history.data ?? []).map((entry) => {
                const Icon = sourceIcons[entry.source] ?? Sparkle;
                const positive = entry.points >= 0;
                return (
                  <div key={entry.id} className="flex items-center gap-4 p-4">
                    <div className={`h-10 w-10 rounded-lg flex items-center justify-center ${
                      positive ? "bg-k2-green/15 text-k2-cyan" : "bg-destructive/10 text-destructive"
                    }`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm text-primary-foreground truncate">{entry.description}</div>
                      <div className="text-xs text-muted-foreground">
                        {sourceLabels[entry.source]} •{" "}
                        {format(new Date(entry.created_at), "dd/MM/yyyy HH:mm", { locale: ptBR })}
                      </div>
                    </div>
                    <div className={`font-mono font-bold ${positive ? "text-k2-lime" : "text-destructive"}`}>
                      {positive ? "+" : ""}{entry.points}
                    </div>
                  </div>
                );
              })}
            </Card>
          </TabsContent>
        </Tabs>
    </>
  );

  if (embedded) return body;

  return (
    <div className="min-h-screen bg-[#050916] text-slate-50 relative overflow-hidden">
      <div className="pointer-events-none fixed inset-0 z-0">
        <div className="absolute top-0 left-1/4 h-[500px] w-[500px] rounded-full bg-k2-cyan/8 blur-[140px] animate-pulse" />
        <div className="absolute bottom-0 right-1/4 h-[500px] w-[500px] rounded-full bg-k2-lime/8 blur-[140px] animate-pulse" style={{ animationDelay: "2s" }} />
        <div className="absolute top-1/2 left-1/2 h-[400px] w-[400px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-k2-green/8 blur-[120px]" />
      </div>
      <DashboardHeader onMenuToggle={() => setMobileOpen((o) => !o)} />
      <DashboardSidebar mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />
      <main className="relative z-10 md:pl-20 pt-16 px-3 sm:px-4 md:px-8 pb-12 w-full max-w-[1500px] mx-auto">
        {body}
      </main>
    </div>
  );
};


const KpiCard = ({
  icon: Icon, label, value, gradient, border, glow, iconColor, accent,
}: any) => (
  <Card className={`p-4 md:p-5 bg-gradient-to-br ${gradient} ${border} backdrop-blur ${glow} flex items-center gap-4 animate-fade-in transition-all duration-300 hover:-translate-y-0.5 hover:border-k2-cyan/30`}>
    <div className={`h-10 w-10 md:h-11 md:w-11 rounded-xl ${accent ?? "bg-k2-header/60 border border-k2-cyan/15"} border flex items-center justify-center shrink-0`}>
      <Icon className={`h-5 w-5 ${iconColor}`} />
    </div>
    <div className="flex-1 min-w-0">
      <div className="text-[10px] md:text-[11px] text-slate-300 uppercase tracking-wide font-semibold leading-tight">
        {label}
      </div>
      <div className="text-xl md:text-2xl font-bold text-white font-mono leading-tight mt-1 truncate">
        {value}
      </div>
    </div>
  </Card>
);

export default Gamificacao;
