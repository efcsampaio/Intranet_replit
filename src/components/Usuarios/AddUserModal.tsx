import { useEffect, useMemo, useState } from "react";
import { UserPlus, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { glassCardClass, filterInputClass, pillButtonClass } from "@/lib/theme";
import ModalCloseButton from "@/components/ModalCloseButton";

interface AddUserModalProps {
  open: boolean;
  onClose: () => void;
}

const AddUserModal = ({ open, onClose }: AddUserModalProps) => {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [modelUserId, setModelUserId] = useState<string>("");
  const [modelSearch, setModelSearch] = useState("");
  const [mustChange, setMustChange] = useState(true);
  const [saving, setSaving] = useState(false);

  const { data: modelUsers } = useQuery({
    queryKey: ["profiles_for_model"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("user_id, name, email, role")
        .order("name", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
    enabled: open,
  });

  const filteredModels = useMemo(() => {
    const list = modelUsers ?? [];
    const q = modelSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (u) =>
        (u.name ?? "").toLowerCase().includes(q) ||
        (u.email ?? "").toLowerCase().includes(q) ||
        (u.role ?? "").toLowerCase().includes(q)
    );
  }, [modelUsers, modelSearch]);

  useEffect(() => {
    if (!open) return;
  }, [open]);

  if (!open) return null;

  function reset() {
    setName("");
    setEmail("");
    setPassword("");
    setModelUserId("");
    setModelSearch("");
    setMustChange(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email || !password) {
      toast.error("Email e senha são obrigatórios.");
      return;
    }
    if (password.length < 6) {
      toast.error("A senha deve ter no mínimo 6 caracteres.");
      return;
    }
    if (!modelUserId) {
      toast.error("Selecione um usuário modelo.");
      return;
    }

    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("create-user", {
        body: {
          email: email.trim(),
          password,
          name: name.trim() || undefined,
          model_user_id: modelUserId,
          must_change_password: mustChange,
        },
      });

      if (error) {
        const response = (error as any)?.context;
        if (response?.json) {
          const body = await response.clone().json().catch(() => null);
          if (body?.error) throw new Error(body.error);
        }
        throw error;
      }
      if (data?.error) throw new Error(data.error);

      toast.success(`Usuário ${email} criado com sucesso.`);
      queryClient.invalidateQueries({ queryKey: ["profiles_all"] });
      reset();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erro ao criar usuário.";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className={glassCardClass + " w-full max-w-md relative"}
        onClick={(e) => e.stopPropagation()}
      >
        <ModalCloseButton onClick={onClose} label="Fechar" />

        <div className="flex items-center gap-3 mb-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/10">
            <UserPlus className="h-4 w-4 text-cyan-400" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-50">Adicionar usuário</h2>
            <p className="text-xs text-slate-400">Crie um novo acesso à intranet.</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-1">
              Nome
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nome completo"
              className={filterInputClass + " w-full px-3 py-2 text-sm"}
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-1">
              E-mail *
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="usuario@k2telecom.com.br"
              required
              className={filterInputClass + " w-full px-3 py-2 text-sm"}
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-1">
              Senha provisória *
            </label>
            <input
              type="text"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo 6 caracteres"
              required
              minLength={6}
              className={filterInputClass + " w-full px-3 py-2 text-sm"}
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-1">
              Usuário modelo *
            </label>
            <input
              type="text"
              value={modelSearch}
              onChange={(e) => setModelSearch(e.target.value)}
              placeholder="Buscar por nome, e-mail ou perfil..."
              className={filterInputClass + " w-full px-3 py-2 text-sm mb-2"}
            />
            <select
              value={modelUserId}
              onChange={(e) => setModelUserId(e.target.value)}
              size={6}
              required
              className={
                filterInputClass +
                " w-full px-2 py-2 text-sm text-slate-100 [&>option]:bg-slate-900 [&>option]:text-slate-100"
              }
            >
              {filteredModels.map((u) => (
                <option key={u.user_id} value={u.user_id}>
                  {(u.name || u.email || u.user_id)} — {u.role}
                  {u.email ? ` (${u.email})` : ""}
                </option>
              ))}
              {!filteredModels.length && (
                <option disabled value="">
                  Nenhum usuário encontrado
                </option>
              )}
            </select>
            <p className="text-[10px] text-slate-500 mt-1">
              O novo usuário herdará o perfil, filas K2Talks e permissões do usuário selecionado.
            </p>
          </div>



          <label className="flex items-center gap-2 text-xs text-slate-300 pt-1">
            <input
              type="checkbox"
              checked={mustChange}
              onChange={(e) => setMustChange(e.target.checked)}
              className="rounded border-white/20 bg-white/5"
            />
            Exigir troca de senha no primeiro login
          </label>

          <div className="flex items-center justify-end gap-2 pt-3">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-3 py-2 text-xs text-slate-300 hover:text-slate-100 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className={pillButtonClass + " flex items-center gap-1.5"}
            >
              {saving ? (
                <>
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Criando...
                </>
              ) : (
                <>
                  <UserPlus className="h-3 w-3" />
                  Criar usuário
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default AddUserModal;
