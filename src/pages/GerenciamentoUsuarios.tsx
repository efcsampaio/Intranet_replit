import { useState } from "react";
import { Users, Save, Search, Link as LinkIcon, UserPlus, KeyRound, Shield, ShieldAlert, Smartphone, Monitor, Tablet } from "lucide-react";
import AddUserModal from "@/components/Usuarios/AddUserModal";
import ResetPasswordModal from "@/components/Usuarios/ResetPasswordModal";
import RolePermissionsModal from "@/components/Usuarios/RolePermissionsModal";
import SecurityEventsModal from "@/components/Usuarios/SecurityEventsModal";
import { useAuth } from "@/contexts/AuthContext";
import { useIsAdmin } from "@/hooks/useIsAdmin";
import { Navigate } from "react-router-dom";
import { useProfiles, useUpdateProfile } from "@/hooks/useProfiles";
import { useOnlineUsers } from "@/hooks/useSessionMonitor";
import type { UserRole } from "@/contexts/AuthContext";
import type { ProfileRecord } from "@/services/profiles";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import { toast } from "sonner";
import { glassCardClass, pageBgClass, filterInputClass, pillButtonClass } from "@/lib/theme";

const ROLES: { value: UserRole; label: string }[] = [
  { value: "admin", label: "Admin" },
  { value: "comercial", label: "Comercial" },
  { value: "suporte", label: "Suporte" },
  { value: "financeiro", label: "Financeiro" },
  { value: "rh", label: "RH" },
  { value: "noc", label: "NOC" },
  { value: "supervisor", label: "Supervisor" },
  { value: "cobranca", label: "Cobrança" },
  { value: "pap", label: "PAP" },
  { value: "hd1", label: "HD1" },
];

interface EditState {
  role: UserRole;
  department: string;
  ixc_funcionario_id: string;
}

const GerenciamentoUsuarios = () => {
  const { user } = useAuth();
  const { data: profiles, isLoading } = useProfiles();
  const updateProfile = useUpdateProfile();

  const [search, setSearch] = useState("");
  const [editMap, setEditMap] = useState<Record<string, EditState>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [permissionsOpen, setPermissionsOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState<ProfileRecord | null>(null);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const onlineUsers = useOnlineUsers();

  const { loading: adminLoading, isAdmin } = useIsAdmin();

  if (adminLoading) {
    return (
      <div className={pageBgClass + " flex items-center justify-center"}>
        <p className="text-slate-400">Verificando permissões…</p>
      </div>
    );
  }
  if (!isAdmin) {
    return <Navigate to="/dashboard" replace />;
  }


  const filtered = (profiles ?? []).filter(
    (p) =>
      p.name?.toLowerCase().includes(search.toLowerCase()) ||
      p.email?.toLowerCase().includes(search.toLowerCase())
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const startIdx = (currentPage - 1) * pageSize;
  const paginated = filtered.slice(startIdx, startIdx + pageSize);

  function getEdit(profile: ProfileRecord): EditState {
    return (
      editMap[profile.user_id] ?? {
        role: profile.role,
        department: profile.department ?? "",
        ixc_funcionario_id: profile.ixc_funcionario_id ?? "",
      }
    );
  }

  function setField<K extends keyof EditState>(
    userId: string,
    field: K,
    value: EditState[K],
    profile: ProfileRecord
  ) {
    setEditMap((prev) => ({
      ...prev,
      [userId]: { ...getEdit(profile), [field]: value },
    }));
  }

  async function handleSave(profile: ProfileRecord) {
    const edit = editMap[profile.user_id];
    if (!edit) return;

    setSavingId(profile.user_id);
    try {
      await updateProfile.mutateAsync({
        user_id: profile.user_id,
        role: edit.role,
        department: edit.department || null,
        ixc_funcionario_id: edit.ixc_funcionario_id.trim() || null,
      });

      setEditMap((prev) => {
        const next = { ...prev };
        delete next[profile.user_id];
        return next;
      });
      toast.success(`Perfil de ${profile.name} atualizado.`);
    } catch {
      toast.error("Erro ao salvar perfil.");
    } finally {
      setSavingId(null);
    }
  }

  function isDirty(profile: ProfileRecord) {
    return !!editMap[profile.user_id];
  }

  return (
    <div className={pageBgClass + " flex flex-col"}>
      <DashboardHeader onMenuToggle={() => setSidebarOpen(!sidebarOpen)} />
      <DashboardSidebar mobileOpen={sidebarOpen} onMobileClose={() => setSidebarOpen(false)} />

      <main className="flex-1 md:ml-16 pt-14 px-4 md:px-8 pb-8 max-w-7xl mx-auto w-full">
        {/* Header */}
        <header className="mb-6">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/10">
                <Users className="h-4 w-4 text-cyan-400" />
              </div>
              <div>
                <h1 className="text-[20px] md:text-[22px] font-semibold tracking-tight text-slate-50">
                  Gerenciamento de Usuários
                </h1>
                <p className="text-sm text-slate-400 mt-1">
                  Configure perfis, departamentos e vínculo com o IXC.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1.5 text-[11px] font-medium text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                {onlineUsers.size} online
              </span>
              <button
                onClick={() => setSecurityOpen(true)}
                className="flex items-center gap-1.5 rounded-full border border-rose-400/30 bg-rose-400/10 px-3 py-1.5 text-[11px] font-medium text-rose-300 hover:bg-rose-400/20 transition-colors"
              >
                <ShieldAlert className="h-3 w-3" />
                Monitoria
              </button>
              <button
                onClick={() => setPermissionsOpen(true)}
                className="flex items-center gap-1.5 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-medium text-cyan-300 hover:bg-cyan-400/20 transition-colors"
              >
                <Shield className="h-3 w-3" />
                Gestão de perfil
              </button>
              <button
                onClick={() => setAddOpen(true)}
                className={pillButtonClass + " flex items-center gap-1.5"}
              >
                <UserPlus className="h-3 w-3" />
                Adicionar usuário
              </button>
            </div>
          </div>
        </header>

        <AddUserModal open={addOpen} onClose={() => setAddOpen(false)} />
        <RolePermissionsModal open={permissionsOpen} onClose={() => setPermissionsOpen(false)} />
        <ResetPasswordModal profile={resetTarget} onClose={() => setResetTarget(null)} />
        <SecurityEventsModal open={securityOpen} onClose={() => setSecurityOpen(false)} />

        {/* Busca */}
        <div className="relative mb-4 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
          <input
            type="text"
            placeholder="Buscar por nome ou e-mail..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            className={filterInputClass + " w-full pl-9 pr-4 py-2 text-sm"}
          />
        </div>

        {/* Tabela */}
        {isLoading ? (
          <p className="text-sm text-slate-400">Carregando usuários...</p>
        ) : (
          <div className={glassCardClass + " mt-4 overflow-hidden !p-0"}>
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-xs text-slate-200">
                <thead className="bg-white/5">
                  <tr>
                    <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Status</th>
                    <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Nome</th>
                    <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400">E-mail</th>
                    <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Perfil</th>
                    <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Departamento</th>
                    <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                      <span className="flex items-center gap-1">
                        <LinkIcon className="h-3 w-3" />
                        ID IXC
                      </span>
                    </th>
                    <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {paginated.map((profile) => {
                    const edit = getEdit(profile);
                    const dirty = isDirty(profile);
                    const saving = savingId === profile.user_id;
                    const presence = onlineUsers.get(profile.user_id);
                    const isOnline = !!presence;
                    const DeviceIcon =
                      presence?.device_type === "mobile" ? Smartphone :
                      presence?.device_type === "tablet" ? Tablet : Monitor;

                    return (
                      <tr key={profile.user_id} className="border-t border-white/5 hover:bg-white/5 transition-colors">
                        <td className="px-4 py-3">
                          {isOnline ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                              <DeviceIcon className="h-3 w-3" />
                              Online
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full border border-white/10 px-2 py-0.5 text-[10px] text-slate-500">
                              <span className="h-1.5 w-1.5 rounded-full bg-slate-600" />
                              Offline
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-sm font-medium text-slate-100">{profile.name}</td>
                        <td className="px-4 py-3 text-xs text-slate-400">{profile.email}</td>
                        <td className="px-4 py-3">
                          <select
                            value={edit.role}
                            onChange={(e) =>
                              setField(profile.user_id, "role", e.target.value as UserRole, profile)
                            }
                            className={filterInputClass}
                          >
                            {ROLES.map((r) => (
                              <option key={r.value} value={r.value}>
                                {r.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3">
                          <input
                            type="text"
                            value={edit.department}
                            onChange={(e) =>
                              setField(profile.user_id, "department", e.target.value, profile)
                            }
                            placeholder="ex: Comercial"
                            className={filterInputClass + " w-32"}
                          />
                        </td>
                        <td className="px-4 py-3">
                          <input
                            type="text"
                            value={edit.ixc_funcionario_id}
                            onChange={(e) =>
                              setField(profile.user_id, "ixc_funcionario_id", e.target.value, profile)
                            }
                            placeholder="ex: 42"
                            className={filterInputClass + " w-24"}
                          />
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            {dirty ? (
                              <button
                                onClick={() => handleSave(profile)}
                                disabled={saving}
                                className={pillButtonClass + " flex items-center gap-1.5"}
                              >
                                <Save className="h-3 w-3" />
                                {saving ? "Salvando..." : "Salvar"}
                              </button>
                            ) : null}
                            <button
                              onClick={() => setResetTarget(profile)}
                              className="flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1 text-[11px] text-slate-300 hover:text-white hover:bg-white/5 transition-colors"
                              title="Resetar senha"
                            >
                              <KeyRound className="h-3 w-3" />
                              Resetar senha
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {/* Paginação */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3 border-t border-white/5 text-xs text-slate-400">
              <div className="flex items-center gap-2">
                <span>
                  {filtered.length === 0
                    ? "Nenhum usuário"
                    : `${startIdx + 1}-${Math.min(startIdx + pageSize, filtered.length)} de ${filtered.length}`}
                </span>
                <select
                  value={pageSize}
                  onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
                  className={filterInputClass + " py-1 text-xs"}
                >
                  {[10, 20, 50, 100].map((n) => (
                    <option key={n} value={n}>{n} / pág.</option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage <= 1}
                  className="rounded-full border border-white/10 px-3 py-1 text-slate-300 hover:bg-white/5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  Anterior
                </button>
                <span className="text-slate-300">
                  Página {currentPage} de {totalPages}
                </span>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage >= totalPages}
                  className="rounded-full border border-white/10 px-3 py-1 text-slate-300 hover:bg-white/5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  Próxima
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default GerenciamentoUsuarios;
