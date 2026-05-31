import { useState, useRef, useEffect } from "react";
import { Search, ChevronDown, Menu, User, Settings, LogOut, Megaphone, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import LogoK2 from "@/components/LogoK2";


interface DashboardHeaderProps {
  onMenuToggle?: () => void;
}

const searchableItems = [
  { label: "Vendas do Dia", category: "Métricas" },
  { label: "Instalações Realizadas", category: "Métricas" },
  { label: "Fila de Atendimento", category: "Métricas" },
  { label: "Nova Funcionalidade no IXC", category: "Notícias" },
  { label: "Treinamento de Vendas", category: "Notícias" },
  { label: "Meta Mensal Atingida", category: "Notícias" },
  { label: "IXC", category: "Menu" },
  { label: "Controle de Vendas", category: "Menu" },
  { label: "E-learning", category: "Menu" },
  { label: "Configurações", category: "Menu" },
];

const DashboardHeader = ({ onMenuToggle }: DashboardHeaderProps) => {
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const canManageAnnouncements = user?.permissions?.includes("announcements");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLDivElement>(null);

  const filteredItems = searchQuery.trim()
    ? searchableItems.filter((item) =>
        item.label.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : [];

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  const handleRefreshPwa = async () => {
    try {
      if ("serviceWorker" in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => null)));
        await Promise.all(regs.map((r) => r.unregister().catch(() => null)));
      }
      if ("caches" in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch (e) {
      console.error("Refresh error", e);
    } finally {
      // Força bypass de cache adicionando timestamp
      const url = new URL(window.location.href);
      url.searchParams.set("_t", Date.now().toString());
      window.location.replace(url.toString());
    }
  };

  return (
    <header
      style={{ top: "var(--marquee-h, 0px)" }}
      className="fixed left-0 right-0 z-40 flex h-14 items-center justify-between bg-[#040c20] border-b border-white/5 px-4 md:px-6"
    >
      {/* Left */}
      <div className="flex items-center gap-3">
        <button
          onClick={onMenuToggle}
          className="md:hidden rounded-lg p-2 text-slate-400 hover:text-white hover:bg-white/5 transition-colors active:scale-95"
          aria-label="Menu"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2">
          <LogoK2 variant="light" className="h-7 md:h-8 w-auto" />
        </div>
      </div>

      {/* Center - Search */}
      <div className="hidden md:flex flex-1 max-w-md mx-8" ref={searchRef}>
        <div className="relative w-full">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
          <input
            type="text"
            placeholder="Buscar..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            className="w-full rounded-lg bg-[#0a1832] border border-white/10 pl-9 pr-3 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-cyan-400 transition-shadow"
            aria-label="Buscar"
          />
          {/* Search results dropdown */}
          {searchFocused && filteredItems.length > 0 && (
            <div className="absolute top-full left-0 right-0 mt-1 rounded-xl bg-[#0a1832] border border-white/10 shadow-[0_18px_45px_rgba(0,0,0,0.65)] overflow-hidden z-50 animate-fade-in">
              {filteredItems.map((item) => (
                <button
                  key={item.label}
                  className="flex w-full items-center justify-between px-4 py-2.5 text-sm text-slate-200 hover:bg-white/5 transition-colors"
                  onClick={() => {
                    setSearchQuery("");
                    setSearchFocused(false);
                  }}
                >
                  <span>{item.label}</span>
                  <span className="text-[10px] text-slate-500">{item.category}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right */}
      <div className="flex items-center gap-3 md:gap-4">
        {/* Refresh PWA */}
        <button
          onClick={handleRefreshPwa}
          className="group relative flex items-center justify-center rounded-lg p-2 text-slate-400 hover:text-cyan-400 hover:bg-white/5 transition-colors active:scale-95"
          aria-label="Atualizar aplicativo"
          title="Atualizar aplicativo"
        >
          <RefreshCw className="h-4 w-4" />
        </button>

        {/* User dropdown */}
        <div className="relative" ref={dropdownRef}>
          <button
            onClick={() => setDropdownOpen(!dropdownOpen)}
            className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-slate-400 hover:text-white hover:bg-white/5 transition-colors active:scale-95"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-cyan-600 text-xs font-bold text-white">
              {user?.initials || "JS"}
            </div>
            <span className="hidden md:block text-sm font-medium text-slate-200">
              {user?.name || "João Silva"}
            </span>
            <ChevronDown
              className={`hidden md:block h-4 w-4 text-slate-500 transition-transform duration-200 ${
                dropdownOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {dropdownOpen && (
            <div className="absolute right-0 top-full mt-2 w-56 rounded-xl bg-[#0a1832] border border-white/10 shadow-[0_18px_45px_rgba(0,0,0,0.65)] overflow-hidden z-50 animate-fade-in">
              <div className="px-4 py-3 border-b border-white/5">
                <p className="text-sm font-medium text-slate-100">{user?.name}</p>
                <p className="text-xs text-slate-500">{user?.email}</p>
                {user?.role && (
                  <p className="text-xs text-cyan-400 mt-1 capitalize">Perfil: {user.role}</p>
                )}
              </div>
              <div className="py-1">
                <button className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-slate-300 hover:bg-white/5 hover:text-white transition-colors">
                  <User className="h-4 w-4" />
                  Meu Perfil
                </button>
                <button className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-slate-300 hover:bg-white/5 hover:text-white transition-colors">
                  <Settings className="h-4 w-4" />
                  Configurações
                </button>
                {canManageAnnouncements && (
                  <button
                    onClick={() => {
                      setDropdownOpen(false);
                      navigate("/admin/announcements");
                    }}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-slate-300 hover:bg-white/5 hover:text-white transition-colors"
                  >
                    <Megaphone className="h-4 w-4 text-cyan-400" />
                    Gerenciar Comunicados
                  </button>
                )}
              </div>
              <div className="border-t border-white/5 py-1">
                <button
                  onClick={handleLogout}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-red-400 hover:bg-red-500/10 hover:text-red-300 transition-colors"
                >
                  <LogOut className="h-4 w-4" />
                  Sair
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};

export default DashboardHeader;
