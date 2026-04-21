import { useQuery } from "@tanstack/react-query";
import { gamificationService } from "@/services/gamification";
import { useAuth } from "@/contexts/AuthContext";

export function useGamificationDashboard() {
  const { user } = useAuth();
  const userId = user?.id;
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;

  const total = useQuery({
    queryKey: ["gam_total", userId],
    queryFn: () => gamificationService.getMyTotalPoints(userId!),
    enabled: !!userId,
    staleTime: 60_000,
  });

  const monthly = useQuery({
    queryKey: ["gam_month", userId, year, month],
    queryFn: () => gamificationService.getMyMonthPoints(userId!, year, month),
    enabled: !!userId,
    staleTime: 60_000,
  });

  const ranking = useQuery({
    queryKey: ["gam_ranking", year, month],
    queryFn: () => gamificationService.getRanking(year, month, 10),
    staleTime: 60_000,
  });

  const missions = useQuery({
    queryKey: ["gam_missions"],
    queryFn: () => gamificationService.getActiveMissions(),
    staleTime: 5 * 60_000,
  });

  const history = useQuery({
    queryKey: ["gam_history", userId],
    queryFn: () => gamificationService.getMyHistory(userId!, 30),
    enabled: !!userId,
    staleTime: 60_000,
  });

  const badges = useQuery({
    queryKey: ["gam_badges_all"],
    queryFn: () => gamificationService.getAllBadges(),
    staleTime: 10 * 60_000,
  });

  const myBadges = useQuery({
    queryKey: ["gam_badges_mine", userId],
    queryFn: () => gamificationService.getMyBadges(userId!),
    enabled: !!userId,
    staleTime: 5 * 60_000,
  });

  return { total, monthly, ranking, missions, history, badges, myBadges, year, month };
}
