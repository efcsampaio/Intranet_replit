import { useState } from "react";
import { Bell } from "lucide-react";
import IntranetSidebar from "@/components/IntranetSidebar";
import StatsBar from "@/components/StatsBar";
import AnnouncementsWidget from "@/components/AnnouncementsWidget";
import QuickLinksWidget from "@/components/QuickLinksWidget";
import DirectoryWidget from "@/components/DirectoryWidget";
import CalendarWidget from "@/components/CalendarWidget";

const Index = () => {
  const [activeNav, setActiveNav] = useState("home");

  return (
    <div className="flex min-h-screen bg-background">
      <IntranetSidebar activeItem={activeNav} onItemClick={setActiveNav} />

      <main className="ml-64 flex-1">
        {/* Top Header */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-border bg-card/80 px-8 backdrop-blur-sm">
          <div>
            <h1 className="font-heading text-xl font-bold text-foreground">Welcome back, John</h1>
            <p className="text-sm text-muted-foreground">Tuesday, April 8, 2026</p>
          </div>
          <div className="flex items-center gap-4">
            <button className="relative rounded-lg p-2 text-muted-foreground hover:bg-muted transition-colors">
              <Bell className="h-5 w-5" />
              <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-destructive" />
            </button>
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
              JD
            </div>
          </div>
        </header>

        {/* Content */}
        <div className="p-8 space-y-6">
          <StatsBar />

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <AnnouncementsWidget />
            <CalendarWidget />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <QuickLinksWidget />
            <DirectoryWidget />
          </div>
        </div>
      </main>
    </div>
  );
};

export default Index;
