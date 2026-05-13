import { useState } from "react";
import { Navigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import LogoK2 from "@/components/LogoK2";

const Login = () => {
  const { login, isAuthenticated, loading: authLoading, user } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#050916]">
        <div className="h-8 w-8 border-[3px] border-slate-700 border-t-cyan-400 rounded-full animate-spin" />
      </div>
    );
  }

  if (isAuthenticated) {
    const dest = user?.role === "noc" ? "/comercial" : "/dashboard";
    return <Navigate to={dest} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password.trim()) {
      toast.error("Preencha todos os campos.");
      return;
    }
    setLoading(true);
    const { error } = await login(email, password);
    setLoading(false);

    if (error) {
      toast.error("Erro ao fazer login", {
        description: error === "Invalid login credentials"
          ? "E-mail ou senha incorretos."
          : error,
      });
    } else {
      toast.success("Login realizado com sucesso!", {
        description: "Bem-vindo de volta à Intranet K2.",
      });
    }
  };

  return (
    <div className="flex min-h-screen">
      {/* Left Panel - Desktop Only */}
      <div className="hidden lg:flex lg:w-1/2 flex-col items-center justify-center bg-[#050916] relative overflow-hidden">
        <div className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-transparent via-cyan-400/50 to-transparent" />
        <div className="absolute -top-40 -right-40 w-80 h-80 rounded-full bg-cyan-500/5 blur-3xl" />
        <div className="absolute -bottom-40 -left-40 w-96 h-96 rounded-full bg-teal-500/5 blur-3xl" />

        <div className="relative z-10 flex flex-col items-center text-center px-12 max-w-lg">
          <LogoK2 variant="light" className="h-16 w-auto mb-8" />
          <h2 className="text-2xl font-semibold text-slate-50 mb-4">
            Bem-vindo ao portal interno
          </h2>
          <p className="text-slate-400 text-base leading-relaxed">
            Acesse suas ferramentas e recursos em um só lugar.
            Gerencie vendas, acompanhe instalações e mantenha-se informado.
          </p>
          <div className="flex gap-2 mt-10">
            <span className="h-2 w-8 rounded-full bg-cyan-400" />
            <span className="h-2 w-2 rounded-full bg-slate-600" />
            <span className="h-2 w-2 rounded-full bg-slate-600" />
          </div>
        </div>

        <div className="absolute bottom-0 left-0 w-full h-px bg-gradient-to-r from-transparent via-cyan-400/30 to-transparent" />
      </div>

      {/* Right Panel - Login Form */}
      <div className="flex w-full lg:w-1/2 flex-col items-center justify-center bg-[#0a0f1e] px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="lg:hidden flex justify-center mb-8">
            <LogoK2 variant="light" className="h-12 w-auto" />
          </div>

          <div className="text-center mb-8">
            <h1 className="text-2xl font-semibold text-slate-50 mb-2">Intranet K2</h1>
            <p className="text-slate-400 text-sm">Faça login para acessar o portal</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="email" className="block text-xs font-medium uppercase tracking-[0.14em] text-slate-400 mb-1.5">
                E-mail
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="usuario@k2network.com.br"
                className="w-full rounded-lg bg-slate-900/80 border border-white/10 px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-cyan-400 transition-shadow"
                aria-label="E-mail"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-xs font-medium uppercase tracking-[0.14em] text-slate-400 mb-1.5">
                Senha
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg bg-slate-900/80 border border-white/10 px-4 py-2.5 pr-10 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-cyan-400 transition-shadow"
                  aria-label="Senha"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200 transition-colors"
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-full bg-cyan-500/10 border border-cyan-500/40 py-2.5 text-sm font-medium text-cyan-300 hover:bg-cyan-500/20 transition-all focus:outline-none focus:ring-1 focus:ring-cyan-400 active:scale-[0.97] disabled:opacity-70"
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="h-4 w-4 border-2 border-cyan-300/30 border-t-cyan-300 rounded-full animate-spin" />
                  Entrando...
                </span>
              ) : (
                "Entrar"
              )}
            </button>
          </form>

          <p className="mt-12 text-center text-xs text-slate-600">
            © 2026 K2 Network. Todos os direitos reservados.
          </p>
        </div>
      </div>
    </div>
  );
};

export default Login;
