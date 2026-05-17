import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import CaixasNapAdmin from "@/components/Admin/CaixasNapAdmin";
import { DEV_USER_EMAIL } from "@/config/devFlags";
import { pageBgClass } from "@/lib/theme";

const AdminCaixasNap = () => {
  const { user } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  if (user?.email?.toLowerCase() !== DEV_USER_EMAIL) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className={pageBgClass}>
      <DashboardHeader onMenuToggle={() => setSidebarOpen(!sidebarOpen)} />
      <DashboardSidebar mobileOpen={sidebarOpen} onMobileClose={() => setSidebarOpen(false)} />
      <main className="container mx-auto px-4 py-6 max-w-6xl">
        <div className="mb-4">
          <h1 className="text-xl font-semibold">Caixas NAP</h1>
          <p className="text-sm text-muted-foreground">
            Gestão das caixas de atendimento detectadas pelo monitor.
          </p>
        </div>
        <CaixasNapAdmin />
      </main>
    </div>
  );
};

export default AdminCaixasNap;
