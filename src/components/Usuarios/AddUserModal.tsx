import { useEffect, useState } from "react";
import { UserPlus, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { UserRole } from "@/contexts/AuthContext";
import { glassCardClass, filterInputClass, pillButtonClass } from "@/lib/theme";
import ModalCloseButton from "@/components/ModalCloseButton";

const ROLES: { value: UserRole; label: string }[] = [
  { value: "admin", label: "Admin" },
  { value: "comercial", label: "Comercial" },
  { value: "pap", label: "PAP" },
  { value: "suporte", label: "Suporte" },
  { value: "financeiro", label: "Financeiro" },
  { value: "rh", label: "RH" },
];

interface AddUserModalProps {
  open: boolean;
  onClose: () => void;
}

const AddUserModal = ({ open, onClose }: AddUserModalProps) => {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("comercial");
  const [mustChange, setMustChange] = useState(true);
  const [saving, setSaving] = useState(false);
  const [queueKeys, setQueueKeys] = useState<string[]>([]);

  const { data: queues } = useQuery({
    queryKey: ["k2talks_queues_active"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("k2talks_queues")
        .select("key, name")
        .eq("active", true)
        .order("name");
      if (error) throw error;
      return data ?? [];
    },
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
  }, [open]);

  if (!open) return null;

  function reset() {
    setName("");
    setEmail("");
    setPassword("");
    setRole("comercial");
    setMustChange(true);
    setQueueKeys([]);
  }

  function toggleQueue(key: string) {
    setQueueKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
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

    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("create-user", {
        body: {
          email: email.trim(),
          password,
          name: name.trim() || undefined,
          role,
          must_change_password: mustChange,
          queue_keys: queueKeys,
        },
      });

      if (error) throw error;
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
              Perfil
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className={filterInputClass + " w-full px-3 py-2 text-sm"}
            >
              {ROLES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-slate-400 mb-1">
              Filas K2Talks
            </label>
            <div className="flex flex-wrap gap-1.5">
              {(queues ?? []).map((q) => {
                const active = queueKeys.includes(q.key);
                return (
                  <button
                    type="button"
                    key={q.key}
                    onClick={() => toggleQueue(q.key)}
                    className={
                      "px-2.5 py-1 text-[11px] rounded-full border transition-colors " +
                      (active
                        ? "bg-cyan-500/20 border-cyan-400/50 text-cyan-100"
                        : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10")
                    }
                  >
                    {q.name}
                  </button>
                );
              })}
              {!queues?.length && (
                <span className="text-[11px] text-slate-500">Nenhuma fila ativa.</span>
              )}
            </div>
            <p className="text-[10px] text-slate-500 mt-1">
              O operador herda as permissões dos perfis atendentes da fila.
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
