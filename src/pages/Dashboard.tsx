import { useState } from "react";
import type { LucideIcon } from "lucide-react";
import { TrendingUp, CheckCircle, Users, Building2, ShoppingCart, X, AlertCircle, Server, GraduationCap, ExternalLink } from "lucide-react";
import { Line, LineChart, ResponsiveContainer } from "recharts";
import ImageWithFallback from "@/components/ImageWithFallback";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import AnnouncementTicker from "@/components/AnnouncementTicker";
import { MetricSkeleton, NewsSkeleton } from "@/components/Skeletons";
import { useAuth } from "@/contexts/AuthContext";
import { useActiveAnnouncement } from "@/hooks/useAnnouncement";
import { useAnnouncementTitle } from "@/hooks/useAnnouncementTitle";
import { useDevlem1List } from "@/hooks/useDevlem1";

const sparkData = {
  clientes: [
    { v: 30 }, { v: 35 }, { v: 28 }, { v: 40 }, { v: 38 }, { v: 42 }, { v: 47 },
  ],
  contratos: [
    { v: 18 }, { v: 20 }, { v: 15 }, { v: 22 }, { v: 19 }, { v: 25 }, { v: 23 },
  ],
  vendas: [
    { v: 50 }, { v: 55 }, { v: 48 }, { v: 60 }, { v: 58 }, { v: 65 }, { v: 70 },
  ],
  filiais: [
    { v: 8 }, { v: 9 }, { v: 10 }, { v: 10 }, { v: 11 }, { v: 12 }, { v: 12 },
  ],
};

const news = [
  {
    title: "Nova Funcionalidade no IXC",
    date: "Há 2 horas",
    description: "Confira as novidades da atualização do sistema IXC com melhorias de performance e novas funcionalidades.",
    fullContent: "O sistema IXC recebeu uma grande atualização que inclui melhorias significativas de performance, nova interface de gerenciamento de clientes, relatórios avançados em tempo real e integração aprimorada com o módulo financeiro. A equipe de TI está disponível para auxiliar na transição.",
    image: "https://images.unsplash.com/photo-1558494949-ef010cbdcc31?w=600&h=400&fit=crop",
  },
  {
    title: "Treinamento de Vendas",
    date: "Ontem",
    description: "Inscrições abertas para o próximo módulo de capacitação da equipe comercial.",
    fullContent: "O módulo 5 do programa de capacitação comercial terá início na próxima segunda-feira. Os tópicos incluem: técnicas avançadas de negociação, gestão de objeções, upselling e cross-selling. As vagas são limitadas a 30 participantes. Inscreva-se pelo portal de E-learning.",
    image: "https://images.unsplash.com/photo-1552664730-d307ca884978?w=600&h=400&fit=crop",
  },
  {
    title: "Meta Mensal Atingida!",
    date: "2 dias atrás",
    description: "Parabéns ao time de vendas pela conquista da meta mensal antes do prazo!",
    fullContent: "A equipe comercial superou a meta mensal em 15%, atingindo 847 novas ativações contra a meta de 736. Destaque para as regionais Sul e Sudeste que tiveram crescimento de 23% e 18% respectivamente. Uma confraternização será organizada para celebrar a conquista.",
    image: "https://images.unsplash.com/photo-1522071820081-009f0129c71c?w=600&h=400&fit=crop",
  },
];

interface Atalho {
  title: string;
  description: string;
  link: string | null;
  icon?: LucideIcon;
  logoUrl?: string;
  iconBg: string;
  iconColor?: string;
  openExternal?: boolean;
}

const IXC_URL = "https://sistemak2.com.br/adm.php";

const atalhosComercial: Atalho[] = [
  { logoUrl: "https://sistemak2.com.br/favicon.ico", title: "IXC", description: "Acessar sistema ERP", link: IXC_URL, iconBg: "bg-k2-cyan/10", openExternal: true },
  { icon: ShoppingCart, title: "Vendas", description: "Gestão de vendas", link: null, iconColor: "text-k2-blue-accent", iconBg: "bg-k2-blue-accent/10" },
  { icon: GraduationCap, title: "Fiberschool", description: "Cursos online", link: "https://k2network.cademi.com.br/auth/login", iconColor: "text-k2-orange", iconBg: "bg-k2-orange/10" },
  { icon: Users, title: "Clientes", description: "Consulta rápida", link: null, iconColor: "text-emerald-500", iconBg: "bg-emerald-500/10" },
];

const Dashboard = () => {
  const { user } = useAuth();
  const isComercial = user?.role === "comercial";
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [selectedNews, setSelectedNews] = useState<typeof news[0] | null>(null);
  const [internalBrowserUrl, setInternalBrowserUrl] = useState<string | null>(null);
  const [internalBrowserTitle, setInternalBrowserTitle] = useState<string>("");
  const { data: activeAnnouncement } = useActiveAnnouncement();

  // Fetch real data from DEVLEM1 API
  const { data: clientesData, isLoading: loadingClientes, error: errorClientes } = useDevlem1List(
    ["clientes-total"], "/cliente", { rp: 1 }
  );
  const { data: contratosData, isLoading: loadingContratos, error: errorContratos } = useDevlem1List(
    ["contratos-total"], "/cliente_contrato", { rp: 1, qtype: "status", query: "A" }
  );
  const { data: filiaisData, isLoading: loadingFiliais, error: errorFiliais } = useDevlem1List(
    ["filiais-total"], "/filial", { rp: 1 }
  );
  const today = new Date().toISOString().slice(0, 10);
  const { data: vendasData, isLoading: loadingVendas, error: errorVendas } = useDevlem1List(
    ["vendas-hoje", today], "/cliente_contrato", { rp: 1, qtype: "data_ativacao", query: today }
  );

  const loading = loadingClientes || loadingContratos || loadingFiliais || loadingVendas;
  const hasError = errorClientes || errorContratos || errorFiliais || errorVendas;

  const metrics = [
    {
      title: "Clientes Cadastrados",
      value: clientesData ? String(clientesData.total) : "—",
      subtitle: "Total na base",
      subtitleColor: "text-k2-cyan",
      icon: Users,
      iconColor: "text-k2-cyan",
      iconBg: "bg-k2-cyan/10",
      sparkColor: "#00D9A3",
      sparkKey: "clientes" as const,
    },
    {
      title: "Contratos Ativos",
      value: contratosData ? String(contratosData.total) : "—",
      subtitle: "Status ativo",
      subtitleColor: "text-muted-foreground",
      icon: CheckCircle,
      iconColor: "text-k2-blue-accent",
      iconBg: "bg-k2-blue-accent/10",
      sparkColor: "#0099CC",
      sparkKey: "contratos" as const,
    },
    {
      title: "Filiais",
      value: filiaisData ? String(filiaisData.total) : "—",
      subtitle: "Unidades ativas",
      subtitleColor: "text-muted-foreground",
      icon: Building2,
      iconColor: "text-k2-orange",
      iconBg: "bg-k2-orange/10",
      sparkColor: "#FF9800",
      sparkKey: "filiais" as const,
    },
    {
      title: "Vendas Hoje",
      value: vendasData ? String(vendasData.total) : "—",
      subtitle: "Contratos ativados",
      subtitleColor: "text-emerald-500",
      icon: ShoppingCart,
      iconColor: "text-emerald-500",
      iconBg: "bg-emerald-500/10",
      sparkColor: "#10B981",
      sparkKey: "vendas" as const,
    },
  ];

  const firstName = user?.name?.split(" ")[0] || "João";

  const handleShortcutNavigation = (link: string, title: string) => {
    setInternalBrowserTitle(title);
    setInternalBrowserUrl(link);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950">
      <DashboardHeader onMenuToggle={() => setSidebarOpen(!sidebarOpen)} />
      <DashboardSidebar
        mobileOpen={sidebarOpen}
        onMobileClose={() => setSidebarOpen(false)}
        onNavigate={(url) => handleShortcutNavigation(url, url.includes("elearning.k2network.com.br") ? "Treinamentos" : "IXC")}
      />
      <AnnouncementTicker announcement={activeAnnouncement ?? null} />

      <main className={`md:ml-2 ${activeAnnouncement?.active ? "pt-[calc(4rem+2.5rem)]" : "pt-16"} min-h-screen`}>
        <div className="p-4 md:p-6">
          <div className="max-w-6xl mx-auto space-y-6 md:space-y-8">
            {/* Welcome */}
            <div className="animate-fade-in">
              <h1 className="text-xl md:text-2xl font-bold text-primary-foreground">
                Olá, {firstName}! <span className="hidden md:inline">👋</span>
              </h1>
              <p className="text-sm text-muted-foreground mt-1">Confira o resumo do dia na K2 Network.</p>
            </div>

            {/* API Error Banner */}
            {hasError && (
              <div className="flex items-center gap-3 rounded-lg bg-destructive/10 border border-destructive/20 p-4 animate-fade-in">
                <AlertCircle className="h-5 w-5 text-destructive shrink-0" />
                <div>
                  <p className="text-sm font-medium text-destructive">Erro ao carregar dados da API</p>
                  <p className="text-xs text-muted-foreground mt-0.5">Verifique sua conexão ou tente novamente mais tarde.</p>
                </div>
              </div>
            )}

            {/* Metrics */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6">
              {loading
                ? Array.from({ length: 4 }).map((_, i) => <MetricSkeleton key={i} />)
                : metrics.map((metric, i) => {
                    const Icon = metric.icon;
                    return (
                      <div
                        key={metric.title}
                        className="rounded-xl bg-white/5 border border-white/10 p-5 md:p-6 shadow-sm hover:shadow-xl hover:border-k2-cyan/40 hover:bg-white/10 hover:scale-[1.02] transition-all duration-300 cursor-pointer backdrop-blur animate-fade-in"
                        style={{ animationDelay: `${i * 0.1}s` }}
                      >
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-sm font-medium text-muted-foreground">{metric.title}</span>
                          <div className={`flex h-10 w-10 items-center justify-center rounded-lg ${metric.iconBg}`}>
                            <Icon className={`h-5 w-5 ${metric.iconColor}`} />
                          </div>
                        </div>
                        <div className="flex items-end justify-between">
                          <div>
                            <p className="text-3xl font-bold text-primary-foreground">{metric.value}</p>
                            <p className={`text-sm mt-1 ${metric.subtitleColor}`}>{metric.subtitle}</p>
                          </div>
                          <div className="h-10 w-20">
                            <ResponsiveContainer width="100%" height="100%">
                              <LineChart data={sparkData[metric.sparkKey]}>
                                <Line
                                  type="monotone"
                                  dataKey="v"
                                  stroke={metric.sparkColor}
                                  strokeWidth={2}
                                  dot={false}
                                />
                              </LineChart>
                            </ResponsiveContainer>
                          </div>
                        </div>
                      </div>
                    );
                  })}
            </div>

            {/* Atalhos Rápidos – perfil comercial */}
            {isComercial && (
              <div className="animate-fade-in" style={{ animationDelay: "0.2s" }}>
                <h2 className="text-xl md:text-2xl font-bold text-primary-foreground mb-4">Atalhos Rápidos</h2>
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                  {atalhosComercial.map((atalho, i) => (
                    <button
                      key={atalho.title}
                      onClick={() => {
                        if (!atalho.link) return;

                        if (atalho.openExternal) {
                          // Ex.: IXC – abre em nova aba porque bloqueia iframe
                          window.open(atalho.link, "_blank", "noopener,noreferrer");
                        } else {
                          // Demais atalhos – usam navegador interno
                          setInternalBrowserTitle(atalho.title);
                          setInternalBrowserUrl(atalho.link);
                        }
                      }}
                      className="group rounded-xl bg-white/5 border border-white/10 p-5 text-left hover:bg-k2-cyan/5 hover:border-k2-cyan/60 hover:shadow-lg hover:translate-y-[-1px] transition-all duration-300 animate-fade-in backdrop-blur"
                      style={{ animationDelay: `${0.25 + i * 0.05}s` }}
                    >
                      <div className="flex items-center gap-3 mb-3">
                        <div className={`p-2 rounded-lg ${atalho.iconBg}`}>
                          {atalho.logoUrl ? (
                            <>
                              <img
                                src={atalho.logoUrl}
                                alt={atalho.title}
                                className="h-5 w-5 object-contain"
                                onError={(e) => {
                                  e.currentTarget.style.display = "none";
                                  const fallback = e.currentTarget.nextElementSibling as HTMLElement | null;
                                  if (fallback) fallback.style.display = "block";
                                }}
                              />
                              <Server
                                className={`h-5 w-5 text-k2-cyan`}
                                style={{ display: "none" }}
                              />
                            </>
                          ) : atalho.icon ? (
                            <atalho.icon className={`h-5 w-5 ${atalho.iconColor}`} />
                          ) : null}
                        </div>
                        <h3 className="font-semibold text-card-foreground group-hover:text-k2-cyan transition-colors flex items-center gap-1">
                          {atalho.title}
                          {atalho.openExternal && (
                            <span className="text-[10px] uppercase tracking-wide text-muted-foreground border border-border rounded px-1">
                              externo
                            </span>
                          )}
                        </h3>
                      </div>
                      <p className="text-sm text-muted-foreground">{atalho.description}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* News Section */}
            <div className="animate-fade-in" style={{ animationDelay: "0.3s" }}>
              <h2 className="text-xl md:text-2xl font-bold text-primary-foreground mb-4">Últimas Notícias</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:gap-5">
                {loading
                  ? Array.from({ length: 3 }).map((_, i) => <NewsSkeleton key={i} />)
                  : news.map((item, i) => (
                      <div
                        key={item.title}
                        onClick={() => setSelectedNews(item)}
                        className="rounded-xl bg-white/5 border border-white/10 overflow-hidden hover:shadow-xl hover:border-k2-blue-accent/60 transition-all duration-300 cursor-pointer group animate-fade-in backdrop-blur"
                        style={{ animationDelay: `${0.4 + i * 0.1}s` }}
                      >
                        <div className="aspect-video overflow-hidden">
                          <ImageWithFallback
                            src={item.image}
                            alt={item.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          />
                        </div>
                        <div className="p-4">
                          <p className="text-[11px] text-muted-foreground mb-1">{item.date}</p>
                          <h3 className="text-sm font-semibold text-card-foreground group-hover:text-k2-blue-accent transition-colors">
                            {item.title}
                          </h3>
                          <p className="text-xs text-muted-foreground mt-2 line-clamp-2">{item.description}</p>
                        </div>
                      </div>
                    ))}
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* News Modal */}
      {selectedNews && (
        <>
          <div
            className="fixed inset-0 z-50 bg-foreground/60 backdrop-blur-sm animate-fade-in"
            onClick={() => setSelectedNews(null)}
          />
          <div className="fixed inset-4 md:inset-auto md:left-1/2 md:top-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:w-full md:max-w-lg z-50 rounded-xl bg-card border border-border shadow-2xl overflow-hidden animate-scale-in">
            <div className="relative aspect-video">
              <ImageWithFallback
                src={selectedNews.image}
                alt={selectedNews.title}
                className="w-full h-full object-cover"
              />
              <button
                onClick={() => setSelectedNews(null)}
                className="absolute top-3 right-3 rounded-full bg-foreground/50 p-1.5 text-primary-foreground hover:bg-foreground/70 transition-colors active:scale-95"
                aria-label="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-6">
              <p className="text-xs text-muted-foreground mb-2">{selectedNews.date}</p>
              <h3 className="text-lg font-bold text-card-foreground mb-3">{selectedNews.title}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">{selectedNews.fullContent}</p>
            </div>
          </div>
        </>
      )}

      {/* Internal Browser Overlay */}
      {internalBrowserUrl && (
        <div className="fixed inset-x-0 bottom-0 z-[60] flex flex-col bg-background">
          {/* Barra superior — respeita header (4rem) + ticker (2.25rem) quando ativo */}
          <div
            className="flex items-center justify-between px-4 border-b border-border bg-card shrink-0"
            style={{
              height: "44px",
              marginTop: activeAnnouncement?.active ? "calc(4rem + 2.25rem)" : "4rem",
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              {/* Bolinhas decorativas estilo navegador */}
              <span className="h-2.5 w-2.5 rounded-full bg-red-500 shrink-0" />
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400 shrink-0" />
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shrink-0" />
              <span className="ml-3 text-xs font-medium text-foreground shrink-0">
                {internalBrowserTitle}
              </span>
              <span className="ml-2 text-xs text-muted-foreground truncate max-w-[180px] md:max-w-sm hidden sm:block">
                {internalBrowserUrl}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {/* Botão abrir em nova aba */}
              <a
                href={internalBrowserUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-muted-foreground hover:text-foreground transition-colors px-2 py-1 rounded hover:bg-muted hidden sm:block"
              >
                Abrir em nova aba
              </a>
              <button
                onClick={() => {
                  setInternalBrowserUrl(null);
                  setInternalBrowserTitle("");
                }}
                className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors px-2 py-1 rounded hover:bg-muted"
              >
                <X className="h-3.5 w-3.5" />
                Fechar
              </button>
            </div>
          </div>

          {/* iframe ocupa o restante da tela */}
          <div className="flex-1">
            <iframe
              src={internalBrowserUrl}
              className="w-full h-full border-0"
              title={internalBrowserTitle}
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default Dashboard;