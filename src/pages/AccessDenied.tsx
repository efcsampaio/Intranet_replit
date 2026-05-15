import { useNavigate } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import accessDeniedImg from "@/assets/access-denied.png";

const AccessDenied = () => {
  const navigate = useNavigate();
  const { user } = useAuth();

  // Para NOC, voltar para Comercial; demais voltam para Dashboard
  const fallback = user?.role === "noc" || user?.role === "supervisor" ? "/comercial" : "/dashboard";

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#040c20] p-6">
      <div className="max-w-2xl w-full text-center space-y-6">
        <img
          src={accessDeniedImg}
          alt="Acesso negado - Você não tem permissão"
          className="mx-auto rounded-2xl shadow-2xl w-full max-w-md"
        />
        <div className="space-y-2">
          <h1 className="text-3xl font-bold text-white">Acesso Negado</h1>
          <p className="text-slate-400">
            Você não tem permissão para acessar esta página.
          </p>
        </div>
        <button
          onClick={() => navigate(fallback, { replace: true })}
          className="inline-flex items-center px-5 py-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-900 font-semibold transition"
        >
          Voltar
        </button>
      </div>
    </div>
  );
};

export default AccessDenied;
