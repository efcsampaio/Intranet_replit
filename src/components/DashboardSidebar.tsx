import { useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard,
  ShoppingCart,
  Settings,
  Users,
  DollarSign,
  MessageSquare,
  BrainCircuit,
  CalendarRange,
  MonitorCog,
  Headset,
  MessagesSquare,
  Radar,
  Music,
  Bot,
  X,
} from "lucide-react";

import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";

type MenuId = "home" | "vendas" | "atlas" | "financeiro" | "historico" | "settings" | "usuarios" | "rh" | "crm" | "ia-analytics" | "agenda-instalacoes" | "ti" | "k2cob" | "k2talks";

const menuItems: { id: MenuId; icon: LucideIcon; label: string; configurable?: boolean; adminOnly?: boolean; route?: string; external?: string }[] = [
  { id: "home", icon: LayoutDashboard, label: "Principal", route: "/dashboard" },
  { id: "vendas", icon: ShoppingCart, label: "Comercial", configurable: true, route: "/comercial" },
  { id: "atlas", icon: Bot, label: "Copilot", configurable: true, route: "/atlas/copilot" },
  { id: "atlas", icon: Radar, label: "Radar", configurable: true, route: "/atlas/radar-comercial" },
  { id: "atlas", icon: Music, label: "Maestro", configurable: true, route: "/atlas/maestro" },
  { id: "financeiro", icon: DollarSign, label: "Financeiro", configurable: true, route: "/financeiro" },
  { id: "crm", icon: MessageSquare, label: "CRM", configurable: true, route: "/crm" },
  { id: "ia-analytics", icon: BrainCircuit, label: "IA Analytics", configurable: true, route: "/ia-analytics" },
  { id: "agenda-instalacoes", icon: CalendarRange, label: "Agenda", route: "/agenda-instalacoes" },
  { id: "ti", icon: MonitorCog, label: "TI", configurable: true, route: "/ti" },
  { id: "k2cob", icon: Headset, label: "Cobrança", configurable: true, route: "/k2cob" },
  { id: "k2talks", icon: MessagesSquare, label: "K2Talks", configurable: true, route: "/k2talks" },
  { id: "rh", icon: Users, label: "RH", configurable: true, route: "/rh" },
  { id: "usuarios", icon: Users, label: "Usuários", configurable: true, route: "/usuarios" },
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
      <nav className="flex flex-col items-center w-full py-3 space-y-2">
        {items.map((item) => {
          const Icon = item.icon;
          const active = isActive(item);
          return (
            <div key={item.id} className="relative group w-full">
              <button
                onClick={() => handleClick(item)}
                className={`relative flex flex-col items-center justify-center w-full py-2 px-1 transition-colors duration-200 ${
                  active
                    ? "text-cyan-400 bg-cyan-500/10 border-l-[3px] border-cyan-400"
                    : "text-slate-500 hover:text-white hover:bg-white/5 border-l-[3px] border-transparent"
                }`}
                aria-label={item.label}
              >
                <Icon className="h-5 w-5 mb-1" />
                <span className="text-[10px] leading-tight text-center px-1">{item.label}</span>
              </button>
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
            className={`relative flex flex-col items-center justify-center w-full py-2 px-1 text-slate-500 hover:text-white hover:bg-white/5 border-l-[3px] border-transparent transition-colors duration-200`}
            aria-label="Configurações"
          >
            <Settings className="h-5 w-5 mb-1" />
            <span className="text-[10px] leading-tight text-center px-1">Configurações</span>
          </button>
        </div>
      )}
    </>
  );
};

const DashboardSidebar = ({ mobileOpen = false, onMobileClose, onNavigate }: DashboardSidebarProps) => {
  const { user } = useAuth();

  const isAdmin = user?.role === "admin";
  const isNoc = user?.role === "noc";
  const isSupervisor = user?.role === "supervisor";
  const isCobranca = user?.role === "cobranca";
  const strictSidebar = isNoc || isSupervisor || isCobranca;

  // Itens gated mesmo para admin — liberados apenas via sidebar_items explícito.
  const ADMIN_GATED = new Set<MenuId>(["atlas"]);

  const allowedMenuItems = menuItems.filter((item) => {
    if (ADMIN_GATED.has(item.id)) {
      return user?.sidebarItems?.includes(item.id) ?? false;
    }
    // Admin: enxerga tudo (exceto os gated acima)
    if (isAdmin) return true;
    // NOC, Supervisor e Cobrança: veem apenas o que está explicitamente liberado em sidebarItems
    if (strictSidebar) return user?.sidebarItems?.includes(item.id) ?? false;
    if (item.adminOnly) return false;
    if (!item.configurable) return true;
    return user?.sidebarItems?.includes(item.id) ?? false;
  });


  const canSeeSettings = isAdmin || !!user?.sidebarItems?.includes("usuarios");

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
