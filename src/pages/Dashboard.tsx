import { TrendingUp, CheckCircle, Users } from "lucide-react";
import newsTech from "@/assets/news-tech.jpg";
import newsTraining from "@/assets/news-training.jpg";
import newsCelebration from "@/assets/news-celebration.jpg";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";

const metrics = [
  {
    title: "Vendas do Dia",
    value: "47",
    subtitle: "+12% vs ontem",
    subtitleColor: "text-k2-cyan",
    icon: TrendingUp,
    iconColor: "text-k2-cyan",
    iconBg: "bg-k2-cyan/10",
  },
  {
    title: "Instalações Realizadas",
    value: "23",
    subtitle: "8 pendentes",
    subtitleColor: "text-muted-foreground",
    icon: CheckCircle,
    iconColor: "text-k2-blue-accent",
    iconBg: "bg-k2-blue-accent/10",
  },
  {
    title: "Fila de Atendimento",
    value: "15",
    subtitle: "Tempo médio: 8min",
    subtitleColor: "text-muted-foreground",
    icon: Users,
    iconColor: "text-k2-orange",
    iconBg: "bg-k2-orange/10",
  },
];

const news = [
  {
    title: "Nova Funcionalidade no IXC",
    date: "Há 2 horas",
    description: "Confira as novidades da atualização do sistema IXC com melhorias de performance e novas funcionalidades.",
    image: newsTech,
  },
  {
    title: "Treinamento de Vendas",
    date: "Ontem",
    description: "Inscrições abertas para o próximo módulo de capacitação da equipe comercial.",
    image: newsTraining,
  },
  {
    title: "Meta Mensal Atingida!",
    date: "2 dias atrás",
    description: "Parabéns ao time de vendas pela conquista da meta mensal antes do prazo!",
    image: newsCelebration,
  },
];

const Dashboard = () => {
  return (
    <div className="min-h-screen bg-background">
      <DashboardHeader />
      <DashboardSidebar />

      {/* Main content */}
      <main className="ml-20 pt-16 min-h-screen">
        <div className="p-6 space-y-8">
          {/* Welcome */}
          <div className="animate-fade-in">
            <h1 className="text-2xl font-bold text-foreground">Olá, João! 👋</h1>
            <p className="text-sm text-muted-foreground mt-1">Confira o resumo do dia na K2 Network.</p>
          </div>

          {/* Metrics */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {metrics.map((metric, i) => {
              const Icon = metric.icon;
              return (
                <div
                  key={metric.title}
                  className="rounded-xl bg-card border border-border p-6 shadow-md hover:shadow-xl hover:scale-105 transition-all duration-300 cursor-pointer animate-fade-in"
                  style={{ animationDelay: `${i * 0.1}s` }}
                >
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-sm font-medium text-muted-foreground">{metric.title}</span>
                    <div className={`flex h-10 w-10 items-center justify-center rounded-lg ${metric.iconBg}`}>
                      <Icon className={`h-5 w-5 ${metric.iconColor}`} />
                    </div>
                  </div>
                  <p className="text-3xl font-bold text-card-foreground">{metric.value}</p>
                  <p className={`text-sm mt-1 ${metric.subtitleColor}`}>{metric.subtitle}</p>
                </div>
              );
            })}
          </div>

          {/* News Section */}
          <div className="animate-fade-in" style={{ animationDelay: "0.3s" }}>
            <h2 className="text-2xl font-bold text-foreground mb-4">Últimas Notícias</h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {news.map((item, i) => (
                <div
                  key={item.title}
                  className="rounded-lg bg-card border border-border overflow-hidden hover:shadow-lg transition-all duration-300 cursor-pointer group animate-fade-in"
                  style={{ animationDelay: `${0.4 + i * 0.1}s` }}
                >
                  <div className="aspect-video overflow-hidden">
                    <img
                      src={item.image}
                      alt={item.title}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  </div>
                  <div className="p-4">
                    <p className="text-xs text-muted-foreground mb-1">{item.date}</p>
                    <h3 className="text-sm font-bold text-card-foreground group-hover:text-k2-blue-accent transition-colors">
                      {item.title}
                    </h3>
                    <p className="text-xs text-muted-foreground mt-2 line-clamp-2">{item.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};

export default Dashboard;
