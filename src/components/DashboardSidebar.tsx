import { useState } from "react";
import {
  LayoutDashboard,
  Server,
  ShoppingCart,
  Clock,
  GraduationCap,
  Settings,
} from "lucide-react";

const menuItems = [
  { id: "home", icon: LayoutDashboard, label: "Home" },
  { id: "ixc", icon: Server, label: "IXC" },
  { id: "vendas", icon: ShoppingCart, label: "Controle de Vendas" },
  { id: "historico", icon: Clock, label: "Histórico de Atividades" },
  { id: "elearning", icon: GraduationCap, label: "E-learning" },
];

const DashboardSidebar = () => {
  const [active, setActive] = useState("home");

  return (
    <aside className="fixed left-0 top-16 z-30 flex h-[calc(100vh-4rem)] w-20 flex-col items-center bg-gradient-to-b from-[#001a33] via-[#003366] to-[#001a33] border-r border-k2-cyan/20 sidebar-glow">
      {/* Top glow line */}
      <div className="w-full h-px bg-gradient-to-r from-transparent via-k2-cyan/50 to-transparent" />

      <nav className="flex flex-1 flex-col items-center pt-4 gap-1">
        {menuItems.map((item) => {
          const Icon = item.icon;
          const isActive = active === item.id;
          return (
            <div key={item.id} className="relative group">
              <button
                onClick={() => setActive(item.id)}
                className={`relative flex h-14 w-14 items-center justify-center rounded-xl transition-all duration-300 ${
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

              {/* Tooltip */}
              <div className="pointer-events-none absolute left-full top-1/2 -translate-y-1/2 ml-3 rounded-lg bg-foreground px-3 py-1.5 text-xs font-medium text-primary-foreground opacity-0 group-hover:opacity-100 transition-opacity duration-200 whitespace-nowrap z-50 shadow-lg">
                {item.label}
                <div className="absolute right-full top-1/2 -translate-y-1/2 border-4 border-transparent border-r-foreground" />
              </div>
            </div>
          );
        })}
      </nav>

      {/* Settings at bottom */}
      <div className="pb-4 relative group">
        <button
          onClick={() => setActive("settings")}
          className={`flex h-14 w-14 items-center justify-center rounded-xl transition-all duration-300 ${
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

      {/* Bottom glow line */}
      <div className="w-full h-px bg-gradient-to-r from-transparent via-k2-cyan/30 to-transparent" />
    </aside>
  );
};

export default DashboardSidebar;
