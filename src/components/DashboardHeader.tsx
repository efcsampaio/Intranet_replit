import { useState, useRef, useEffect } from "react";
import { Search, Bell, ChevronDown, Menu, User, Settings, LogOut, Megaphone } from "lucide-react";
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

  return (
    <header className="fixed top-0 left-0 right-0 z-40 flex h-16 items-center justify-between bg-k2-header px-4 md:px-6">
      {/* Left */}
      <div className="flex items-center gap-3">
        <button
          onClick={onMenuToggle}
          className="md:hidden rounded-lg p-2 text-primary-foreground/70 hover:bg-k2-mid transition-colors active:scale-95"
          aria-label="Menu"
        >
          <Menu className="h-5 w-5" />
        </button>
        <LogoK2 variant="light" className="h-8 md:h-10 w-auto" />
      </div>

      {/* Center - Search */}
      <div className="hidden md:flex flex-1 max-w-md mx-8" ref={searchRef}>
        <div className="relative w-full">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-primary-foreground/40" />
          <input
            type="text"
            placeholder="Buscar..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            className="w-full rounded-lg bg-k2-mid pl-10 pr-4 py-2 text-sm text-primary-foreground placeholder:text-primary-foreground/40 focus:outline-none focus:ring-1 focus:ring-k2-cyan/50 transition-shadow"
            aria-label="Buscar"
          />
          {/* Search results dropdown */}
          {searchFocused && filteredItems.length > 0 && (
            <div className="absolute top-full left-0 right-0 mt-1 rounded-lg bg-card border border-border shadow-xl overflow-hidden z-50 animate-fade-in">
              {filteredItems.map((item) => (
                <button
                  key={item.label}
                  className="flex w-full items-center justify-between px-4 py-2.5 text-sm text-card-foreground hover:bg-muted transition-colors"
                  onClick={() => {
                    setSearchQuery("");
                    setSearchFocused(false);
                  }}
                >
                  <span>{item.label}</span>
                  <span className="text-xs text-muted-foreground">{item.category}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right */}
      <div className="flex items-center gap-2 md:gap-4">
        {/* Notifications */}
        <button
          className="relative rounded-lg p-2 text-primary-foreground/70 hover:bg-k2-mid transition-colors active:scale-95"
          aria-label="Notificações"
        >
          <Bell className="h-5 w-5" />
          <span className="absolute top-1 right-1 flex h-4 w-4 items-center justify-center rounded-full bg-destructive text-[10px] font-bold text-destructive-foreground animate-pulse">
            3
          </span>
        </button>

        {/* User dropdown */}
        <div className="relative" ref={dropdownRef}>
          <button
            onClick={() => setDropdownOpen(!dropdownOpen)}
            className="flex items-center gap-2 md:gap-3 rounded-lg px-2 md:px-3 py-1.5 hover:bg-k2-mid transition-colors active:scale-95"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-k2-cyan text-xs font-bold text-accent-foreground">
              {user?.initials || "JS"}
            </div>
            <span className="hidden md:block text-sm font-medium text-primary-foreground">
              {user?.name || "João Silva"}
            </span>
            <ChevronDown
              className={`hidden md:block h-4 w-4 text-primary-foreground/50 transition-transform duration-200 ${
                dropdownOpen ? "rotate-180" : ""
              }`}
            />
          </button>

          {dropdownOpen && (
            <div className="absolute right-0 top-full mt-2 w-56 rounded-lg bg-card border border-border shadow-xl overflow-hidden z-50 animate-fade-in">
              <div className="px-4 py-3 border-b border-border">
                <p className="text-sm font-medium text-card-foreground">{user?.name}</p>
                <p className="text-xs text-muted-foreground">{user?.email}</p>
                {user?.role && (
                  <p className="text-xs text-k2-cyan mt-1 capitalize">Perfil: {user.role}</p>
                )}
              </div>
              <div className="py-1">
                <button className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-card-foreground hover:bg-muted transition-colors">
                  <User className="h-4 w-4" />
                  Meu Perfil
                </button>
                <button className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-card-foreground hover:bg-muted transition-colors">
                  <Settings className="h-4 w-4" />
                  Configurações
                </button>
                {canManageAnnouncements && (
                  <button
                    onClick={() => {
                      setDropdownOpen(false);
                      navigate("/admin/announcements");
                    }}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-card-foreground hover:bg-muted transition-colors"
                  >
                    <Megaphone className="h-4 w-4 text-k2-cyan" />
                    Gerenciar Comunicados
                  </button>
                )}
              </div>
              <div className="border-t border-border py-1">
                <button
                  onClick={handleLogout}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-destructive hover:bg-destructive/10 transition-colors"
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
