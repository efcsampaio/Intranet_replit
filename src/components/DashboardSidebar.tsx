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
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";

type MenuId = "home" | "ixc" | "vendas" | "historico" | "elearning" | "settings" | "usuarios";

const menuItems: { id: MenuId; icon: LucideIcon; label: string; permission?: string; route?: string; external?: string }[] = [
  { id: "home", icon: LayoutDashboard, label: "Dashboard", route: "/dashboard" },
  { id: "ixc", icon: Server, label: "IXC", permission: "ixc", external: "https://sistemak2.com.br/adm.php" },
  { id: "vendas", icon: ShoppingCart, label: "Controle de Vendas", permission: "vendas", route: "/comercial" },
  { id: "historico", icon: Clock, label: "Histórico de Atividades", permission: "historico" },
  { id: "elearning", icon: GraduationCap, label: "Fiberschool", permission: "elearning", external: "https://k2network.cademi.com.br/auth/login" },
  { id: "usuarios", icon: Users, label: "Usuários", permission: "settings", route: "/usuarios" },
];

interface DashboardSidebarProps {
  mobileOpen?: boolean;
  onMobileClose?: () => void;
  onNavigate?: (url: string) => void;
}

const SidebarNav = ({
  items,
  canSeeSettings,
  onNavigate,
  onMobileClose,
}: {
  items: typeof menuItems;
  canSeeSettings: boolean;
  onNavigate?: (url: string) => void;
  onMobileClose?: () => void;
}) => {
  const location = useLocation();
  const navigate = useNavigate();

  const isActive = (item: typeof menuItems[0]) => {
    if (!item.route) return false;
    return location.pathname === item.route || location.pathname.startsWith(item.route + "/");
  };

  const handleClick = (item: typeof menuItems[0]) => {
    if (item.external) {
      if (onNavigate) onNavigate(item.external);
      else window.open(item.external, "_blank", "noopener,noreferrer");
    } else if (item.route) {
      navigate(item.route);
    }
    onMobileClose?.();
  };

  return (
    <>
      <nav className="flex flex-col items-center w-full py-3 space-y-1">
        {items.map((item) => {
          const Icon = item.icon;
          const active = isActive(item);
          return (
            <div key={item.id} className="relative group w-full">
              <button
                onClick={() => handleClick(item)}
                className={`relative flex items-center justify-center w-full h-11 transition-colors duration-200 ${
                  active
                    ? "text-cyan-400 bg-cyan-500/10 border-l-[3px] border-cyan-400"
                    : "text-slate-500 hover:text-white hover:bg-white/5 border-l-[3px] border-transparent"
                }`}
                aria-label={item.label}
              >
                <Icon className="h-5 w-5" />
              </button>
              {/* Tooltip */}
              <div className="pointer-events-none absolute left-full top-1/2 -translate-y-1/2 ml-3 rounded-lg bg-[#0a1832] border border-white/10 px-3 py-1.5 text-xs font-medium text-slate-100 opacity-0 group-hover:opacity-100 transition-opacity duration-200 whitespace-nowrap z-50 shadow-lg">
                {item.label}
                <div className="absolute right-full top-1/2 -translate-y-1/2 border-4 border-transparent border-r-[#0a1832]" />
              </div>
            </div>
          );
        })}
      </nav>

      {/* Settings at bottom */}
      {canSeeSettings && (
        <div className="mt-auto pb-4 relative group w-full">
          <button
            onClick={() => {
              onMobileClose?.();
            }}
            className={`relative flex items-center justify-center w-full h-11 text-slate-500 hover:text-white hover:bg-white/5 border-l-[3px] border-transparent transition-colors duration-200`}
            aria-label="Configurações"
          >
            <Settings className="h-5 w-5" />
          </button>
          <div className="pointer-events-none absolute left-full top-1/2 -translate-y-1/2 ml-3 rounded-lg bg-[#0a1832] border border-white/10 px-3 py-1.5 text-xs font-medium text-slate-100 opacity-0 group-hover:opacity-100 transition-opacity duration-200 whitespace-nowrap z-50 shadow-lg">
            Configurações
            <div className="absolute right-full top-1/2 -translate-y-1/2 border-4 border-transparent border-r-[#0a1832]" />
          </div>
        </div>
      )}
    </>
  );
};

const DashboardSidebar = ({ mobileOpen = false, onMobileClose, onNavigate }: DashboardSidebarProps) => {
  const { user } = useAuth();

  const allowedMenuItems = menuItems.filter((item) => {
    if (!item.permission) return true;
    if (!user?.permissions) return true;
    return user.permissions.includes(item.permission);
  });

  const canSeeSettings = !!user?.permissions?.includes("settings");

  return (
    <>
      {/* Desktop sidebar — always visible, compact */}
      <aside className="hidden md:flex fixed left-0 top-14 bottom-0 z-30 w-16 flex-col items-center bg-[#040c20] border-r border-white/5">
        <SidebarNav items={allowedMenuItems} canSeeSettings={canSeeSettings} onNavigate={onNavigate} />
      </aside>

      {/* Mobile overlay */}
      {mobileOpen && (
        <>
          <div
            className="md:hidden fixed inset-0 z-40 bg-black/60 backdrop-blur-sm animate-fade-in"
            onClick={onMobileClose}
          />
          <aside className="md:hidden fixed left-0 top-0 z-50 h-full w-16 flex flex-col items-center bg-[#040c20] border-r border-white/5 animate-slide-in-left">
            <div className="flex h-14 w-full items-center justify-center border-b border-white/5">
              <button
                onClick={onMobileClose}
                className="rounded-lg p-2 text-slate-400 hover:text-white hover:bg-white/5 transition-colors active:scale-95"
                aria-label="Fechar menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <SidebarNav
              items={allowedMenuItems}
              canSeeSettings={canSeeSettings}
              onNavigate={onNavigate}
              onMobileClose={onMobileClose}
            />
          </aside>
        </>
      )}
    </>
  );
};

export default DashboardSidebar;
