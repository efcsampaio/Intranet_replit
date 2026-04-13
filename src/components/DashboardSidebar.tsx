import { useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard,
  Server,
  ShoppingCart,
  Clock,
  GraduationCap,
  Settings,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";

type MenuId = "home" | "ixc" | "vendas" | "historico" | "elearning" | "settings" | "usuarios";

const menuItems: { id: MenuId; icon: LucideIcon; label: string; permission?: string }[] = [
  { id: "home", icon: LayoutDashboard, label: "Home" },
  { id: "ixc", icon: Server, label: "IXC", permission: "ixc" },
  { id: "vendas", icon: ShoppingCart, label: "Controle de Vendas", permission: "vendas" },
  { id: "historico", icon: Clock, label: "Histórico de Atividades", permission: "historico" },
  { id: "elearning", icon: GraduationCap, label: "Fiberschool", permission: "elearning" },
  { id: "usuarios", icon: Users, label: "Usuários", permission: "settings" },
];

const menuLinks: Record<MenuId, string | null> = {
  home: null,
  ixc: "https://sistemak2.com.br/",
  vendas: null,
  historico: null,
  elearning: "https://k2network.cademi.com.br/auth/login",
  settings: null,
  usuarios: "/usuarios",
};

interface DashboardSidebarProps {
  mobileOpen?: boolean;
  onMobileClose?: () => void;
  onNavigate?: (url: string) => void;
}

const SidebarContent = ({
  active,
  setActive,
  items,
  canSeeSettings,
  onNavigate,
}: {
  active: MenuId;
  setActive: (id: MenuId) => void;
  items: typeof menuItems;
  canSeeSettings: boolean;
  onNavigate?: (url: string) => void;
}) => (
  <>
    <div className="w-full h-px bg-gradient-to-r from-transparent via-k2-cyan/50 to-transparent" />
    <nav className="flex flex-1 flex-col items-center pt-4 gap-1">
      {items.map((item) => {
        const Icon = item.icon;
        const isActive = active === item.id;
        return (
          <div key={item.id} className="relative group">
            <button
              onClick={() => {
                setActive(item.id);
                const link = menuLinks[item.id];
                if (link) {
                  if (link.startsWith("/")) {
                    window.location.href = link;
                  } else if (onNavigate) {
                    onNavigate(link);
                  } else {
                    window.open(link, "_blank", "noopener,noreferrer");
                  }
                }
              }}
              className={`relative flex h-14 w-14 items-center justify-center rounded-xl transition-all duration-300 active:scale-95 ${
                isActive
                  ? "bg-k2-mid border-l-[3px] border-k2-cyan glow-cyan animate-glow-pulse"
                  : "hover:bg-k2-mid/60 hover:scale-110 hover:glow-cyan"
              }`}
              aria-label={item.label}
            >
              <Icon
                className={`h-5 w-5 transition-colors duration-300 ${
                  isActive ? "text-k2-cyan" : "text-sidebar-foreground group-hover:text-primary-foreground"
                }`}
              />
            </button>
            <div className="pointer-events-none absolute left-full top-1/2 -translate-y-1/2 ml-3 rounded-lg bg-foreground px-3 py-1.5 text-xs font-medium text-primary-foreground opacity-0 group-hover:opacity-100 transition-opacity duration-200 whitespace-nowrap z-50 shadow-lg">
              {item.label}
              <div className="absolute right-full top-1/2 -translate-y-1/2 border-4 border-transparent border-r-foreground" />
            </div>
          </div>
        );
      })}
    </nav>

    {canSeeSettings && (
      <div className="pb-4 relative group">
        <button
          onClick={() => setActive("settings")}
          className={`flex h-14 w-14 items-center justify-center rounded-xl transition-all duration-300 active:scale-95 ${
            active === "settings"
              ? "bg-k2-mid border-l-[3px] border-k2-cyan glow-cyan"
              : "hover:bg-k2-mid/60 hover:scale-110"
          }`}
          aria-label="Configurações"
        >
          <Settings
            className={`h-5 w-5 transition-colors ${
              active === "settings" ? "text-k2-cyan" : "text-sidebar-foreground group-hover:text-primary-foreground"
            }`}
          />
        </button>
        <div className="pointer-events-none absolute left-full top-1/2 -translate-y-1/2 ml-3 rounded-lg bg-foreground px-3 py-1.5 text-xs font-medium text-primary-foreground opacity-0 group-hover:opacity-100 transition-opacity duration-200 whitespace-nowrap z-50 shadow-lg">
          Configurações
          <div className="absolute right-full top-1/2 -translate-y-1/2 border-4 border-transparent border-r-foreground" />
        </div>
      </div>
    )}
    <div className="w-full h-px bg-gradient-to-r from-transparent via-k2-cyan/30 to-transparent" />
  </>
);

const DashboardSidebar = ({ mobileOpen = false, onMobileClose, onNavigate }: DashboardSidebarProps) => {
  const [active, setActive] = useState<MenuId>("home");
  const [hovered, setHovered] = useState(false);
  const { user } = useAuth();

  const allowedMenuItems = menuItems.filter((item) => {
    if (!item.permission) return true;
    if (!user?.permissions) return true;
    return user.permissions.includes(item.permission);
  });

  const canSeeSettings = !!user?.permissions?.includes("settings");

  return (
    <>
      {/* Desktop: hover-reveal dock */}
      <div
        className="hidden md:block fixed left-0 top-16 bottom-0 z-40"
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        {/* Collapsed rail indicator */}
        <div
          className={`h-full transition-all duration-300 ease-in-out overflow-hidden ${
            hovered ? "w-20" : "w-1.5"
          }`}
        >
          {hovered ? (
            <aside className="h-full w-20 flex flex-col items-center bg-gradient-to-b from-[hsl(210,100%,8%)] via-[hsl(210,100%,20%)] to-[hsl(210,100%,8%)] border-r border-k2-cyan/20 sidebar-glow animate-fade-in">
              <SidebarContent active={active} setActive={setActive} items={allowedMenuItems} canSeeSettings={canSeeSettings} onNavigate={onNavigate} />
            </aside>
          ) : (
            <div className="h-full w-1.5 bg-gradient-to-b from-transparent via-k2-cyan/30 to-transparent" />
          )}
        </div>
      </div>

      {/* Mobile overlay — unchanged */}
      {mobileOpen && (
        <>
          <div
            className="md:hidden fixed inset-0 z-40 bg-foreground/60 backdrop-blur-sm animate-fade-in"
            onClick={onMobileClose}
          />
          <aside className="md:hidden fixed left-0 top-0 z-50 h-full w-20 flex flex-col items-center bg-gradient-to-b from-[hsl(210,100%,8%)] via-[hsl(210,100%,20%)] to-[hsl(210,100%,8%)] border-r border-k2-cyan/20 sidebar-glow animate-slide-in-left">
            <div className="flex h-16 w-full items-center justify-center">
              <button
                onClick={onMobileClose}
                className="rounded-lg p-2 text-primary-foreground/70 hover:bg-k2-mid transition-colors active:scale-95"
                aria-label="Fechar menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <SidebarContent
              active={active}
              setActive={(id) => {
                setActive(id);
                onMobileClose?.();
              }}
              items={allowedMenuItems}
              canSeeSettings={canSeeSettings}
              onNavigate={onNavigate}
            />
          </aside>
        </>
      )}
    </>
  );
};

export default DashboardSidebar;
