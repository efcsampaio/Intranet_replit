import { Search, Bell, ChevronDown } from "lucide-react";
import LogoK2 from "@/components/LogoK2";

const DashboardHeader = () => {
  return (
    <header className="fixed top-0 left-0 right-0 z-40 flex h-16 items-center justify-between bg-k2-header px-6">
      {/* Left - Logo */}
      <div className="flex items-center">
        <LogoK2 variant="light" className="h-10 w-auto" />
      </div>

      {/* Center - Search */}
      <div className="hidden md:flex flex-1 max-w-md mx-8">
        <div className="relative w-full">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-primary-foreground/40" />
          <input
            type="text"
            placeholder="Buscar..."
            className="w-full rounded-lg bg-k2-mid pl-10 pr-4 py-2 text-sm text-primary-foreground placeholder:text-primary-foreground/40 focus:outline-none focus:ring-1 focus:ring-k2-cyan/50 transition-shadow"
            aria-label="Buscar"
          />
        </div>
      </div>

      {/* Right - Notifications & User */}
      <div className="flex items-center gap-4">
        {/* Notifications */}
        <button className="relative rounded-lg p-2 text-primary-foreground/70 hover:bg-k2-mid transition-colors" aria-label="Notificações">
          <Bell className="h-5 w-5" />
          <span className="absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-full bg-destructive text-[10px] font-bold text-destructive-foreground">
            3
          </span>
        </button>

        {/* User */}
        <button className="flex items-center gap-3 rounded-lg px-3 py-1.5 hover:bg-k2-mid transition-colors">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-k2-cyan text-xs font-bold text-accent-foreground">
            JS
          </div>
          <span className="hidden md:block text-sm font-medium text-primary-foreground">João Silva</span>
          <ChevronDown className="hidden md:block h-4 w-4 text-primary-foreground/50" />
        </button>
      </div>
    </header>
  );
};

export default DashboardHeader;
