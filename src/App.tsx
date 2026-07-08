import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createBrowserRouter, RouterProvider, Navigate } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import PushPermissionBanner from "@/components/PushPermissionBanner";
import GlobalAnnouncementTicker from "@/components/GlobalAnnouncementTicker";
import GlobalCelebrationMarquee from "@/components/GlobalCelebrationMarquee";
import { useSessionMonitor } from "@/hooks/useSessionMonitor";

const SessionMonitorMount = () => {
  useSessionMonitor();
  return null;
};

const Login = lazy(() => import("./pages/Login"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const AdminAnnouncements = lazy(() => import("./pages/AdminAnnouncements"));
const ChangePassword = lazy(() => import("./pages/ChangePassword"));
const DashboardComercial = lazy(() => import("./pages/DashboardComercial"));
const Financeiro = lazy(() => import("./pages/Financeiro"));
const NotFound = lazy(() => import("./pages/NotFound"));
const GerenciamentoUsuarios = lazy(() => import("./pages/GerenciamentoUsuarios"));
const Gamificacao = lazy(() => import("./pages/Gamificacao"));
const AdminGamificacao = lazy(() => import("./pages/AdminGamificacao"));
const CRM = lazy(() => import("./pages/CRM"));
const IaAnalytics = lazy(() => import("./pages/IaAnalytics"));
const AgendaInstalacoes = lazy(() => import("./pages/AgendaInstalacoes"));
const Privacy = lazy(() => import("./pages/Privacy"));
const AccessDenied = lazy(() => import("./pages/AccessDenied"));
const AdminGeocodificacao = lazy(() => import("./pages/AdminGeocodificacao"));
const AdminCaixasNap = lazy(() => import("./pages/AdminCaixasNap"));
const DevTesteSugestaoCaixa = lazy(() => import("./pages/DevTesteSugestaoCaixa"));
const DevMonitorNap = lazy(() => import("./pages/DevMonitorNap"));
const DevMapaLeve = lazy(() => import("./pages/DevMapaLeve"));
const TI = lazy(() => import("./pages/TI"));
const K2Cob = lazy(() => import("./pages/K2Cob"));
const K2Talks = lazy(() => import("./pages/K2Talks"));
const K2TalksQueueDetail = lazy(() => import("./pages/K2TalksQueueDetail"));
const RadarComercial = lazy(() => import("./modules/atlas/radar-comercial/RadarComercialPage"));
const AtlasMaestro = lazy(() => import("./modules/atlas/maestro/MaestroPage"));
const AtlasCopilot = lazy(() => import("./modules/atlas/copilot/CopilotPage"));
const AtlasPilot = lazy(() => import("./modules/atlas/maestro/pilot/PilotControlPage"));
const AtlasPiloto = lazy(() => import("./pages/AtlasPiloto"));
const AtlasHub = lazy(() => import("./pages/AtlasHub"));
const DispatchOps = lazy(() => import("./pages/DispatchOps"));

const RH = lazy(() => import("./pages/RH"));




const PageLoader = () => (
  <div className="flex min-h-screen items-center justify-center bg-background">
    <div className="flex flex-col items-center gap-3">
      <div className="h-8 w-8 border-[3px] border-muted border-t-k2-cyan rounded-full animate-spin" />
      <span className="text-sm text-muted-foreground">Carregando...</span>
    </div>
  </div>
);

// Mapa: rota -> id de sidebar_item necessário para acessar
// Rotas não listadas aqui são acessíveis a qualquer usuário autenticado.
const ROUTE_PERMISSION: Record<string, string> = {
  "/dashboard": "home",
  "/comercial": "vendas",
  "/financeiro": "financeiro",
  "/usuarios": "usuarios",
  "/crm": "crm",
  "/ia-analytics": "ia-analytics",
  "/agenda-instalacoes": "agenda-instalacoes",
  "/gamificacao": "rh",
  "/gamificacao/admin": "rh",
  "/rh": "rh",
  "/admin/announcements": "announcements",
  "/ti": "ti",
  "/k2cob": "k2cob",
  "/k2talks": "k2talks",
  "/atlas/radar-comercial": "atlas",
  "/atlas/maestro": "atlas",
  "/atlas/copilot": "atlas",
  "/atlas/maestro/piloto": "atlas",
  "/atlas/piloto": "atlas",
};

// Rotas gated que NÃO recebem o bypass de admin (liberadas explicitamente
// por sidebar_item mesmo para administradores).
const ADMIN_BYPASS_EXEMPT = new Set<string>(["/atlas/radar-comercial", "/atlas/maestro", "/atlas/copilot", "/atlas/maestro/piloto"]);



const ProtectedRoute = ({ children, routePath }: { children: React.ReactNode; routePath?: string }) => {
  const { isAuthenticated, loading, user } = useAuth();

  if (loading) return <PageLoader />;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (user?.mustChangePassword) return <Navigate to="/change-password" replace />;

  // Rotas gated (ADMIN_BYPASS_EXEMPT) exigem sidebar_item mesmo para admin.
  const isAdmin = user?.role === "admin";
  const isExempt = routePath ? ADMIN_BYPASS_EXEMPT.has(routePath) : false;
  if ((!isAdmin || isExempt) && routePath) {
    const required = ROUTE_PERMISSION[routePath];
    if (required) {
      const allowed =
        user?.sidebarItems?.includes(required) ||
        user?.permissions?.includes(required);
      if (!allowed) {
        return (
          <>
            <PushPermissionBanner />
            <AccessDenied />
          </>
        );
      }
    }
  }


  return (
    <>
      <SessionMonitorMount />
      <PushPermissionBanner />
      <GlobalAnnouncementTicker />
      <GlobalCelebrationMarquee />
      {children}
    </>
  );
};

const ChangePasswordRoute = ({ children }: { children: React.ReactNode }) => {
  const { isAuthenticated, loading, user } = useAuth();
  if (loading) return <PageLoader />;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  // Se não precisa trocar senha, redireciona conforme o perfil
  if (!user?.mustChangePassword) {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
};

const SuspenseWrap = ({ children }: { children: React.ReactNode }) => (
  <Suspense fallback={<PageLoader />}>{children}</Suspense>
);

const router = createBrowserRouter([
  { path: "/", element: <Navigate to="/login" replace /> },
  {
    path: "/login",
    element: <SuspenseWrap><Login /></SuspenseWrap>,
  },
  {
    path: "/change-password",
    element: <SuspenseWrap><ChangePasswordRoute><ChangePassword /></ChangePasswordRoute></SuspenseWrap>,
  },
  {
    path: "/dashboard",
    element: <SuspenseWrap><ProtectedRoute routePath="/dashboard"><Dashboard /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/admin/announcements",
    element: <SuspenseWrap><ProtectedRoute routePath="/admin/announcements"><AdminAnnouncements /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/admin/geocodificacao",
    element: <SuspenseWrap><ProtectedRoute><AdminGeocodificacao /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/admin/caixas",
    element: <SuspenseWrap><ProtectedRoute><AdminCaixasNap /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/dev/teste-sugestao-caixa",
    element: <SuspenseWrap><ProtectedRoute><DevTesteSugestaoCaixa /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/dev/monitor-nap",
    element: <SuspenseWrap><ProtectedRoute><DevMonitorNap /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/dev/mapa-leve",
    element: <SuspenseWrap><ProtectedRoute><DevMapaLeve /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/comercial",
    element: <SuspenseWrap><ProtectedRoute routePath="/comercial"><DashboardComercial /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/financeiro",
    element: <SuspenseWrap><ProtectedRoute routePath="/financeiro"><Financeiro /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/usuarios",
    element: <SuspenseWrap><ProtectedRoute routePath="/usuarios"><GerenciamentoUsuarios /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/gamificacao",
    element: <SuspenseWrap><ProtectedRoute routePath="/gamificacao"><Gamificacao /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/gamificacao/admin",
    element: <SuspenseWrap><ProtectedRoute routePath="/gamificacao/admin"><AdminGamificacao /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/crm",
    element: <SuspenseWrap><ProtectedRoute routePath="/crm"><CRM /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/ia-analytics",
    element: <SuspenseWrap><ProtectedRoute routePath="/ia-analytics"><IaAnalytics /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/agenda-instalacoes",
    element: <SuspenseWrap><ProtectedRoute routePath="/agenda-instalacoes"><AgendaInstalacoes /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/ti",
    element: <SuspenseWrap><ProtectedRoute routePath="/ti"><TI /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/k2cob",
    element: <SuspenseWrap><ProtectedRoute routePath="/k2cob"><K2Cob /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/k2talks",
    element: <SuspenseWrap><ProtectedRoute routePath="/k2talks"><K2Talks /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/k2talks/:queueKey",
    element: <SuspenseWrap><ProtectedRoute routePath="/k2talks"><K2TalksQueueDetail /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/atlas/radar-comercial",
    element: <SuspenseWrap><ProtectedRoute routePath="/atlas/radar-comercial"><RadarComercial /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/atlas/maestro",
    element: <SuspenseWrap><ProtectedRoute routePath="/atlas/maestro"><AtlasMaestro /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/atlas/copilot",
    element: <SuspenseWrap><ProtectedRoute routePath="/atlas/copilot"><AtlasCopilot /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/atlas/maestro/piloto/:campaignId",
    element: <SuspenseWrap><ProtectedRoute routePath="/atlas/maestro/piloto"><AtlasPilot /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/atlas/piloto",
    element: <SuspenseWrap><ProtectedRoute routePath="/atlas/piloto"><AtlasPiloto /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/atlas",
    element: <SuspenseWrap><ProtectedRoute><AtlasHub /></ProtectedRoute></SuspenseWrap>,
  },
  {
    path: "/admin/dispatch-ops",
    element: <SuspenseWrap><ProtectedRoute><DispatchOps /></ProtectedRoute></SuspenseWrap>,
  },




  {

    path: "/rh",
    element: <SuspenseWrap><ProtectedRoute routePath="/rh"><RH /></ProtectedRoute></SuspenseWrap>,
  },

  {
    path: "/privacy",
    element: <SuspenseWrap><Privacy /></SuspenseWrap>,
  },
  {
    path: "*",
    element: <SuspenseWrap><NotFound /></SuspenseWrap>,
  },
]);

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthProvider>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <RouterProvider router={router} />
      </TooltipProvider>
    </AuthProvider>
  </QueryClientProvider>
);

export default App;
