import AnnouncementTicker from "@/components/AnnouncementTicker";
import { useActiveAnnouncement } from "@/hooks/useAnnouncement";
import { useAnnouncementTitle } from "@/hooks/useAnnouncementTitle";

/**
 * Renders the announcement marquee globally on every authenticated screen.
 * Mounted once in ProtectedRoute so it appears regardless of route or user.
 */
const GlobalAnnouncementTicker = () => {
  const { data: activeAnnouncement } = useActiveAnnouncement();
  useAnnouncementTitle(activeAnnouncement ?? null);
  return <AnnouncementTicker announcement={activeAnnouncement ?? null} />;
};

export default GlobalAnnouncementTicker;
