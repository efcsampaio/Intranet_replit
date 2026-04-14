import { useState } from "react";
import { Eye, EyeOff, Lock, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import LogoK2 from "@/components/LogoK2";
import { glassCardClass, pageBgClass } from "@/lib/theme";

const ChangePassword = () => {
  const { updatePassword } = useAuth();
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (newPassword.length < 8) {
      toast.error("A senha deve ter pelo menos 8 caracteres.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("As senhas não coincidem.");
      return;
    }

    setLoading(true);
    const { error } = await updatePassword(newPassword);
    setLoading(false);

    if (error) {
      toast.error("Erro ao alterar a senha", { description: error });
    } else {
      toast.success("Senha alterada com sucesso!", {
        description: "Você será redirecionado ao dashboard.",
      });
    }
  };

  return (
    <div className={pageBgClass + " flex items-center justify-center px-4"}>
      <div className="w-full max-w-md">
        <div className="flex justify-center mb-6">
          <LogoK2 variant="light" className="h-10 w-auto" />
        </div>

        <div className={glassCardClass + " !px-8 !py-8 animate-fade-in"}>
          <div className="flex flex-col items-center mb-6">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-cyan-500/10 mb-4">
              <ShieldCheck className="h-6 w-6 text-cyan-400" />
            </div>
            <h1 className="text-xl font-semibold text-slate-50 text-center">
              Alteração de senha obrigatória
            </h1>
            <p className="text-sm text-slate-400 text-center mt-2">
              Por segurança, você precisa definir uma nova senha antes de continuar.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label htmlFor="new-password" className="block text-xs font-medium uppercase tracking-[0.14em] text-slate-400 mb-1.5">
                Nova senha
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                <input
                  id="new-password"
                  type={showPassword ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  className="w-full rounded-lg bg-slate-900/80 border border-white/10 pl-10 pr-10 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-cyan-400 transition-shadow"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200 transition-colors"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="confirm-password" className="block text-xs font-medium uppercase tracking-[0.14em] text-slate-400 mb-1.5">
                Confirmar nova senha
              </label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
                <input
                  id="confirm-password"
                  type={showPassword ? "text" : "password"}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Repita a nova senha"
                  className="w-full rounded-lg bg-slate-900/80 border border-white/10 pl-10 pr-10 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-cyan-400 transition-shadow"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-full bg-cyan-500/10 border border-cyan-500/40 py-2.5 text-sm font-medium text-cyan-300 hover:bg-cyan-500/20 transition-all active:scale-[0.97] disabled:opacity-70"
            >
              {loading ? (
                <span className="flex items-center justify-center gap-2">
                  <span className="h-4 w-4 border-2 border-cyan-300/30 border-t-cyan-300 rounded-full animate-spin" />
                  Salvando...
                </span>
              ) : (
                "Definir nova senha"
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};

export default ChangePassword;
