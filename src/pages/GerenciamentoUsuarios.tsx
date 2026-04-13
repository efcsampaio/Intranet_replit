import { useState } from "react";
import { Users, Save, Search, Link as LinkIcon } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useProfiles, useUpdateProfile } from "@/hooks/useProfiles";
import type { UserRole } from "@/contexts/AuthContext";
import type { ProfileRecord } from "@/services/profiles";
import DashboardHeader from "@/components/DashboardHeader";
import DashboardSidebar from "@/components/DashboardSidebar";
import { toast } from "sonner";
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from "@/components/ui/table";

const ROLES: { value: UserRole; label: string }[] = [
  { value: "admin", label: "Admin" },
  { value: "comercial", label: "Comercial" },
  { value: "suporte", label: "Suporte" },
  { value: "financeiro", label: "Financeiro" },
  { value: "rh", label: "RH" },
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

  if (user?.role !== "admin") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <p className="text-muted-foreground">Acesso restrito a administradores.</p>
      </div>
    );
  }

  const filtered = (profiles ?? []).filter(
    (p) =>
      p.name?.toLowerCase().includes(search.toLowerCase()) ||
      p.email?.toLowerCase().includes(search.toLowerCase())
  );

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
    <div className="min-h-screen bg-background flex flex-col">
      <DashboardHeader onMenuToggle={() => setSidebarOpen(!sidebarOpen)} />
      <DashboardSidebar mobileOpen={sidebarOpen} onMobileClose={() => setSidebarOpen(false)} />

      <main className="flex-1 pt-20 px-4 md:px-8 pb-8 max-w-7xl mx-auto w-full">
        {/* Header */}
        <div className="mb-6">
          <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
            <Users className="h-5 w-5 text-primary" />
            Gerenciamento de Usuários
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Configure perfis, departamentos e vínculo com o IXC.
          </p>
        </div>

        {/* Busca */}
        <div className="relative mb-4 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Buscar por nome ou e-mail..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full bg-white/5 border border-white/10 rounded-lg pl-9 pr-4 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>

        {/* Tabela */}
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Carregando usuários...</p>
        ) : (
          <div className="border border-border rounded-xl overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead>E-mail</TableHead>
                  <TableHead>Perfil</TableHead>
                  <TableHead>Departamento</TableHead>
                  <TableHead>
                    <span className="flex items-center gap-1">
                      <LinkIcon className="h-3 w-3" />
                      ID IXC
                    </span>
                  </TableHead>
                  <TableHead>Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((profile) => {
                  const edit = getEdit(profile);
                  const dirty = isDirty(profile);
                  const saving = savingId === profile.user_id;

                  return (
                    <TableRow key={profile.user_id}>
                      <TableCell className="font-medium">{profile.name}</TableCell>
                      <TableCell className="text-muted-foreground text-xs">{profile.email}</TableCell>
                      <TableCell>
                        <select
                          value={edit.role}
                          onChange={(e) =>
                            setField(profile.user_id, "role", e.target.value as UserRole, profile)
                          }
                          className="bg-white/5 border border-white/10 rounded-md px-2 py-1 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-primary/40"
                        >
                          {ROLES.map((r) => (
                            <option key={r.value} value={r.value}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                      </TableCell>
                      <TableCell>
                        <input
                          type="text"
                          value={edit.department}
                          onChange={(e) =>
                            setField(profile.user_id, "department", e.target.value, profile)
                          }
                          placeholder="ex: Comercial"
                          className="bg-white/5 border border-white/10 rounded-md px-2 py-1 text-xs text-foreground w-32 focus:outline-none focus:ring-1 focus:ring-primary/40"
                        />
                      </TableCell>
                      <TableCell>
                        <input
                          type="text"
                          value={edit.ixc_funcionario_id}
                          onChange={(e) =>
                            setField(profile.user_id, "ixc_funcionario_id", e.target.value, profile)
                          }
                          placeholder="ex: 42"
                          className="bg-white/5 border border-white/10 rounded-md px-2 py-1 text-xs text-foreground w-24 focus:outline-none focus:ring-1 focus:ring-primary/40"
                        />
                      </TableCell>
                      <TableCell>
                        {dirty ? (
                          <button
                            onClick={() => handleSave(profile)}
                            disabled={saving}
                            className="flex items-center gap-1.5 text-xs font-medium bg-primary text-primary-foreground rounded-md px-3 py-1.5 hover:bg-primary/90 transition-colors disabled:opacity-50"
                          >
                            <Save className="h-3 w-3" />
                            {saving ? "Salvando..." : "Salvar"}
                          </button>
                        ) : (
                          <span className="text-muted-foreground text-xs">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </main>
    </div>
  );
};

export default GerenciamentoUsuarios;
