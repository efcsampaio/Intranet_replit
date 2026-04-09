import { useState } from "react";
import { useNavigate, Navigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import LogoK2 from "@/components/LogoK2";

const Login = () => {
  const navigate = useNavigate();
  const { login, isAuthenticated, loading: authLoading } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="h-8 w-8 border-[3px] border-muted border-t-k2-cyan rounded-full animate-spin" />
      </div>
    );
  }

  if (isAuthenticated) return <Navigate to="/dashboard" replace />;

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
      navigate("/dashboard");
    }
  };

  return (
    <div className="flex min-h-screen">
      {/* Left Panel - Desktop Only */}
      <div className="hidden lg:flex lg:w-1/2 flex-col items-center justify-center bg-gradient-to-br from-[#003366] to-[#004d99] relative overflow-hidden">
        <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-k2-cyan/0 via-k2-cyan to-k2-cyan/0" />
        <div className="absolute -top-40 -right-40 w-80 h-80 rounded-full bg-k2-cyan/5 blur-3xl" />
        <div className="absolute -bottom-40 -left-40 w-96 h-96 rounded-full bg-k2-teal/5 blur-3xl" />

        <div className="relative z-10 flex flex-col items-center text-center px-12 max-w-lg">
          <LogoK2 variant="light" className="h-16 w-auto mb-8" />
          <h2 className="text-2xl font-bold text-primary-foreground mb-4">
            Bem-vindo ao portal interno
          </h2>
          <p className="text-primary-foreground/80 text-base leading-relaxed">
            Acesse suas ferramentas e recursos em um só lugar.
            Gerencie vendas, acompanhe instalações e mantenha-se informado.
          </p>
          <div className="flex gap-2 mt-10">
            <span className="h-2 w-8 rounded-full bg-k2-cyan" />
            <span className="h-2 w-2 rounded-full bg-primary-foreground/30" />
            <span className="h-2 w-2 rounded-full bg-primary-foreground/30" />
          </div>
        </div>

        <div className="absolute bottom-0 left-0 w-full h-1 bg-gradient-to-r from-k2-cyan/0 via-k2-cyan/50 to-k2-cyan/0" />
      </div>

      {/* Right Panel - Login Form */}
      <div className="flex w-full lg:w-1/2 flex-col items-center justify-center bg-card px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="lg:hidden flex justify-center mb-8">
            <LogoK2 variant="dark" className="h-12 w-auto" />
          </div>

          <div className="text-center mb-8">
            <h1 className="text-2xl font-bold text-foreground mb-2">Intranet K2</h1>
            <p className="text-muted-foreground text-sm">Faça login para acessar o portal</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="email" className="block text-sm font-semibold text-foreground mb-1.5">
                E-mail
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="usuario@k2network.com.br"
                className="w-full rounded-lg border border-input bg-background px-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-shadow"
                aria-label="E-mail"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-semibold text-foreground mb-1.5">
                Senha
              </label>
              <div className="relative">
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-input bg-background px-4 py-2.5 pr-10 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring transition-shadow"
                  aria-label="Senha"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-primary py-2.5 text-sm font-semibold text-primary-foreground transition-all hover:bg-[#002244] focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 active:scale-[0.97] disabled:opacity-70"
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="h-4 w-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
                  Entrando...
                </span>
              ) : (
                "Entrar"
              )}
            </button>
          </form>

          <p className="mt-12 text-center text-xs text-muted-foreground">
            © 2026 K2 Network. Todos os direitos reservados.
          </p>
        </div>
      </div>
    </div>
  );
};

export default Login;
