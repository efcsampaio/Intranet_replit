import { useState } from "react";
import { KeyRound, X, Eye, EyeOff, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import type { ProfileRecord } from "@/services/profiles";
import { filterInputClass, pillButtonClass } from "@/lib/theme";

interface ResetPasswordModalProps {
  profile: ProfileRecord | null;
  onClose: () => void;
}

function generatePassword(length = 10) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
  let out = "";
  const arr = new Uint32Array(length);
  crypto.getRandomValues(arr);
  for (let i = 0; i < length; i++) out += chars[arr[i] % chars.length];
  return out;
}

const ResetPasswordModal = ({ profile, onClose }: ResetPasswordModalProps) => {
  const [password, setPassword] = useState(() => generatePassword());
  const [show, setShow] = useState(true);
  const [saving, setSaving] = useState(false);

  if (!profile) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    if (password.length < 6) {
      toast.error("A senha deve ter pelo menos 6 caracteres.");
      return;
    }

    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("reset-user-password", {
        body: { user_id: profile.user_id, new_password: password },
      });
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);

      await navigator.clipboard.writeText(password).catch(() => {});
      toast.success(`Senha redefinida. A nova senha foi copiada para a área de transferência.`);
      onClose();
    } catch (err: any) {
      toast.error(err?.message || "Erro ao resetar senha.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0a1832] p-6 shadow-2xl">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/10">
              <KeyRound className="h-4 w-4 text-cyan-400" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-50">Resetar senha</h2>
              <p className="text-xs text-slate-400 mt-0.5 truncate max-w-[260px]">
                {profile.name} • {profile.email}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:text-white hover:bg-white/5"
            aria-label="Fechar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Nova senha</label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  type={show ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={filterInputClass + " w-full pr-9 font-mono"}
                  minLength={6}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShow((s) => !s)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  tabIndex={-1}
                >
                  {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setPassword(generatePassword())}
                className="rounded-lg border border-white/10 px-2.5 text-slate-300 hover:text-white hover:bg-white/5"
                title="Gerar nova senha"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            </div>
            <p className="text-[11px] text-slate-500 mt-1.5">
              O usuário será obrigado a trocar a senha no próximo login. A senha será copiada automaticamente.
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-white/10 px-4 py-1.5 text-xs text-slate-300 hover:text-white hover:bg-white/5"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className={pillButtonClass + " flex items-center gap-1.5"}
            >
              <KeyRound className="h-3 w-3" />
              {saving ? "Resetando..." : "Resetar senha"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ResetPasswordModal;
