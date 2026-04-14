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
import { glassCardClass, pageBgClass } from "@/lib/theme";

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
  { logoUrl: "https://sistemak2.com.br/favicon.ico", title: "IXC", description: "Acessar sistema ERP", link: IXC_URL, iconBg: "bg-cyan-500/10", openExternal: true },
  { icon: ShoppingCart, title: "Vendas", description: "Gestão de vendas", link: null, iconColor: "text-sky-400", iconBg: "bg-sky-500/10" },
  { icon: GraduationCap, title: "Fiberschool", description: "Área de membros K2", link: "https://k2network.cademi.com.br/auth/login", iconColor: "text-amber-400", iconBg: "bg-amber-500/10", openExternal: true },
  { icon: Users, title: "Clientes", description: "Consulta rápida", link: null, iconColor: "text-emerald-400", iconBg: "bg-emerald-500/10" },
];

const Dashboard = () => {
  const { user } = useAuth();
  const isComercial = user?.role === "comercial";
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [selectedNews, setSelectedNews] = useState<typeof news[0] | null>(null);
  const { data: activeAnnouncement } = useActiveAnnouncement();
  useAnnouncementTitle(activeAnnouncement ?? null);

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
      subtitleColor: "text-cyan-400",
      icon: Users,
      iconColor: "text-cyan-400",
      iconBg: "bg-cyan-500/10",
      sparkColor: "#22d3ee",
      sparkKey: "clientes" as const,
    },
    {
      title: "Contratos Ativos",
      value: contratosData ? String(contratosData.total) : "—",
      subtitle: "Status ativo",
      subtitleColor: "text-slate-400",
      icon: CheckCircle,
      iconColor: "text-sky-400",
      iconBg: "bg-sky-500/10",
      sparkColor: "#38bdf8",
      sparkKey: "contratos" as const,
    },
    {
      title: "Filiais",
      value: filiaisData ? String(filiaisData.total) : "—",
      subtitle: "Unidades ativas",
      subtitleColor: "text-slate-400",
      icon: Building2,
      iconColor: "text-amber-400",
      iconBg: "bg-amber-500/10",
      sparkColor: "#fbbf24",
      sparkKey: "filiais" as const,
    },
    {
      title: "Vendas Hoje",
      value: vendasData ? String(vendasData.total) : "—",
      subtitle: "Contratos ativados",
      subtitleColor: "text-emerald-400",
      icon: ShoppingCart,
      iconColor: "text-emerald-400",
      iconBg: "bg-emerald-500/10",
      sparkColor: "#34d399",
      sparkKey: "vendas" as const,
    },
  ];

  const firstName = user?.name?.split(" ")[0] || "João";

  return (
    <div className={pageBgClass}>
      <DashboardHeader onMenuToggle={() => setSidebarOpen(!sidebarOpen)} />
      <DashboardSidebar
        mobileOpen={sidebarOpen}
        onMobileClose={() => setSidebarOpen(false)}
        onNavigate={(url) => window.open(url, "_blank", "noopener,noreferrer")}
      />
      <AnnouncementTicker announcement={activeAnnouncement ?? null} />

      <main className={`md:ml-16 ${activeAnnouncement?.active ? "pt-[calc(3.5rem+2.5rem)]" : "pt-14"} min-h-screen`}>
        <div className="p-4 md:p-6">
          <div className="max-w-6xl mx-auto space-y-6 md:space-y-8">
            {/* Welcome */}
            <header className="mb-6 animate-fade-in">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h1 className="text-[20px] md:text-[22px] font-semibold tracking-tight text-slate-50">
                    Olá, {firstName}! 👋
                  </h1>
                  <p className="text-sm text-slate-400 mt-1">Confira o resumo do dia na K2 Network.</p>
                </div>
              </div>
            </header>

            {/* API Error Banner */}
            {hasError && (
              <div className="flex items-center gap-3 rounded-2xl bg-red-500/10 border border-red-500/20 p-4 animate-fade-in">
                <AlertCircle className="h-5 w-5 text-red-400 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-red-300">Erro ao carregar dados da API</p>
                  <p className="text-xs text-slate-400 mt-0.5">Verifique sua conexão ou tente novamente mais tarde.</p>
                </div>
              </div>
            )}

            {/* Metrics */}
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-200">Indicadores Gerais</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {loading
                  ? Array.from({ length: 4 }).map((_, i) => <MetricSkeleton key={i} />)
                  : metrics.map((metric, i) => {
                      const Icon = metric.icon;
                      return (
                        <div
                          key={metric.title}
                          className={glassCardClass + " cursor-pointer animate-fade-in"}
                          style={{ animationDelay: `${i * 0.1}s` }}
                        >
                          <div className="flex items-center justify-between mb-3">
                            <span className="text-xs font-medium uppercase tracking-[0.14em] text-slate-400">{metric.title}</span>
                            <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${metric.iconBg}`}>
                              <Icon className={`h-4 w-4 ${metric.iconColor}`} />
                            </div>
                          </div>
                          <div className="flex items-end justify-between">
                            <div>
                              <p className="text-3xl font-semibold text-slate-50">{metric.value}</p>
                              <p className={`text-xs mt-1 ${metric.subtitleColor}`}>{metric.subtitle}</p>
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
            </section>

            {/* Atalhos Rápidos – perfil comercial */}
            {isComercial && (
              <section className="space-y-3 animate-fade-in" style={{ animationDelay: "0.2s" }}>
                <h2 className="text-sm font-semibold text-slate-200">Atalhos Rápidos</h2>
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                  {atalhosComercial.map((atalho, i) => (
                    <button
                      key={atalho.title}
                      onClick={() => {
                        if (!atalho.link) return;
                        window.open(atalho.link, "_blank", "noopener,noreferrer");
                      }}
                      className={glassCardClass + " text-left group animate-fade-in"}
                      style={{ animationDelay: `${0.25 + i * 0.05}s` }}
                    >
                      <div className="flex items-center gap-3 mb-3">
                        <div className={`p-2 rounded-xl ${atalho.iconBg}`}>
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
                              <Server className="h-5 w-5 text-cyan-400" style={{ display: "none" }} />
                            </>
                          ) : atalho.icon ? (
                            <atalho.icon className={`h-5 w-5 ${atalho.iconColor}`} />
                          ) : null}
                        </div>
                        <h3 className="font-semibold text-slate-100 group-hover:text-cyan-300 transition-colors flex items-center gap-1">
                          {atalho.title}
                          {atalho.openExternal && (
                            <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
                          )}
                        </h3>
                      </div>
                      <p className="text-xs text-slate-400">{atalho.description}</p>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* News Section */}
            <section className="space-y-3 animate-fade-in" style={{ animationDelay: "0.3s" }}>
              <h2 className="text-sm font-semibold text-slate-200">Últimas Notícias</h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {loading
                  ? Array.from({ length: 3 }).map((_, i) => <NewsSkeleton key={i} />)
                  : news.map((item, i) => (
                      <div
                        key={item.title}
                        onClick={() => setSelectedNews(item)}
                        className="rounded-2xl bg-white/5 border border-white/10 overflow-hidden hover:border-cyan-400/40 hover:bg-white/[0.07] transition-all duration-300 cursor-pointer group animate-fade-in backdrop-blur-md"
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
                          <p className="text-[11px] text-slate-500 mb-1">{item.date}</p>
                          <h3 className="text-sm font-semibold text-slate-100 group-hover:text-cyan-300 transition-colors">
                            {item.title}
                          </h3>
                          <p className="text-xs text-slate-400 mt-2 line-clamp-2">{item.description}</p>
                        </div>
                      </div>
                    ))}
              </div>
            </section>
          </div>
        </div>
      </main>

      {/* News Modal */}
      {selectedNews && (
        <>
          <div
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm animate-fade-in"
            onClick={() => setSelectedNews(null)}
          />
          <div className="fixed inset-4 md:inset-auto md:left-1/2 md:top-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:w-full md:max-w-lg z-50 rounded-2xl bg-[#050916] border border-white/10 shadow-[0_18px_45px_rgba(0,0,0,0.65)] overflow-hidden animate-scale-in">
            <div className="relative aspect-video">
              <ImageWithFallback
                src={selectedNews.image}
                alt={selectedNews.title}
                className="w-full h-full object-cover"
              />
              <button
                onClick={() => setSelectedNews(null)}
                className="absolute top-3 right-3 h-7 w-7 flex items-center justify-center rounded-full bg-white/5 text-slate-400 hover:text-slate-100 hover:bg-white/10 transition-colors active:scale-95"
                aria-label="Fechar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 md:p-6">
              <p className="text-xs text-slate-500 mb-2">{selectedNews.date}</p>
              <h3 className="text-sm font-semibold text-slate-100 mb-3">{selectedNews.title}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">{selectedNews.fullContent}</p>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default Dashboard;
