import { createContext, useContext, useState, useEffect, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import type { User as SupabaseUser, Session } from "@supabase/supabase-js";

export type UserRole = "admin" | "comercial" | "suporte" | "financeiro" | "rh" | "noc" | "supervisor" | "cobranca" | "pap" | "hd1";

export type HiddenTabsMap = Record<string, string[]>;

interface User {
  id: string;
  name: string;
  email: string;
  initials: string;
  department: string;
  role: UserRole;
  roles: UserRole[];
  permissions: string[];
  sidebarItems: string[];
  dashboardCards: string[];
  hiddenTabs: HiddenTabsMap;
  mustChangePassword: boolean;
  ixcFuncionarioId: string | null;
}

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  loading: boolean;
  login: (email: string, password: string) => Promise<{ error?: string }>;
  logout: () => Promise<void>;
  updatePassword: (newPassword: string) => Promise<{ error?: string }>;
}

const AuthContext = createContext<AuthContextType | null>(null);

// "ponto" está reservado para um futuro módulo de controle de ponto na intranet
const ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  admin: ["home", "ixc", "ponto", "elearning", "vendas", "historico", "settings", "announcements"],
  comercial: ["home", "ixc", "vendas", "elearning"],
  pap: ["home", "vendas"],
  suporte: ["home", "ixc", "ponto", "elearning", "historico"],
  financeiro: ["home", "ixc", "historico"],
  rh: ["home", "ponto", "elearning", "historico"],
  noc: ["vendas", "agenda-instalacoes"],
  supervisor: ["home", "vendas", "crm", "agenda-instalacoes", "historico"],
  cobranca: ["k2cob", "ixc"],
  hd1: ["home", "k2talks"],
};

function buildUser(
  profile: any,
  rolePerms: { sidebar_items: string[]; dashboard_cards: string[]; hidden_tabs?: HiddenTabsMap | null }[],
  roles: UserRole[]
): User {
  const role = (profile.role as UserRole) || "comercial";
  const effectiveRoles = Array.from(new Set([role, ...roles]));
  const name = profile.name || profile.email?.split("@")[0] || "Usuário";
  const parts = name.split(" ");
  const initials = parts.length >= 2
    ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase()
    : name.slice(0, 2).toUpperCase();
  const extraSidebar: string[] = Array.isArray(profile.extra_sidebar_items) ? profile.extra_sidebar_items : [];
  const extraPermissions: string[] = Array.isArray(profile.extra_permissions) ? profile.extra_permissions : [];
  const sidebarItems = Array.from(new Set([...rolePerms.flatMap((perm) => perm.sidebar_items ?? []), ...extraSidebar]));
  const dashboardCards = Array.from(new Set(rolePerms.flatMap((perm) => perm.dashboard_cards ?? [])));
  // Interseção dos hidden_tabs de todas as roles: só esconde a aba se TODAS as
  // roles do usuário a escondem (mais permissivo = evita esconder aba para quem
  // tem uma role extra que a libera).
  const hiddenTabs: HiddenTabsMap = {};
  const validPerms = rolePerms.filter((p) => p && p.hidden_tabs && typeof p.hidden_tabs === "object");
  if (validPerms.length > 0) {
    const first = validPerms[0].hidden_tabs as HiddenTabsMap;
    for (const [page, tabs] of Object.entries(first)) {
      const intersected = tabs.filter((tab) =>
        validPerms.every((p) => Array.isArray((p.hidden_tabs as any)?.[page]) && (p.hidden_tabs as any)[page].includes(tab))
      );
      if (intersected.length > 0) hiddenTabs[page] = intersected;
    }
  }
  const permissions = Array.from(
    new Set([
      ...effectiveRoles.flatMap((effectiveRole) => ROLE_PERMISSIONS[effectiveRole] || []),
      ...extraPermissions,
    ])
  );

  return {
    id: profile.user_id,
    name,
    email: profile.email || "",
    initials,
    department: profile.department || "",
    role,
    roles: effectiveRoles,
    permissions,
    sidebarItems,
    dashboardCards,
    hiddenTabs,
    mustChangePassword: profile.must_change_password ?? false,
    ixcFuncionarioId: profile.ixc_funcionario_id ?? null,
  };
}

const USER_CACHE_KEY = "intranetk2.cachedUser.v1";

function readCachedUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_CACHE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as User;
  } catch {
    return null;
  }
}

function writeCachedUser(u: User | null) {
  try {
    if (u) localStorage.setItem(USER_CACHE_KEY, JSON.stringify(u));
    else localStorage.removeItem(USER_CACHE_KEY);
  } catch {
    /* ignore */
  }
}

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  // Hidrata imediatamente do cache para evitar "deslogar" em F5/refresh.
  const [user, setUserState] = useState<User | null>(() => readCachedUser());
  const [loading, setLoading] = useState(() => !readCachedUser());

  const setUser = (u: User | null) => {
    setUserState(u);
    writeCachedUser(u);
  };

  async function fetchProfile(supabaseUser: SupabaseUser) {
    try {
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("user_id", supabaseUser.id)
        .maybeSingle();

      if (error) {
        // Erro transitório (rede/RLS): mantém o usuário cacheado para não deslogar.
        console.warn("Falha ao atualizar perfil, mantendo sessão em cache:", error.message);
        return;
      }
      if (!data) {
        // Perfil realmente não existe — aí sim limpa.
        setUser(null);
        return;
      }
      const role = (data.role as UserRole) || "comercial";
      const extraRoles: UserRole[] = [];
      if (role !== "cobranca") {
        const { data: hasCobranca } = await supabase.rpc("has_role", {
          _user_id: supabaseUser.id,
          _role: "cobranca",
        });
        if (hasCobranca) extraRoles.push("cobranca");
      }
      const roles = Array.from(new Set([role, ...extraRoles]));
      const { data: permData } = await supabase
        .from("role_permissions" as any)
        .select("sidebar_items, dashboard_cards, hidden_tabs")
        .in("role", roles);
      setUser(buildUser(data, (permData as any) ?? [], roles));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      // Ignora TOKEN_REFRESHED / USER_UPDATED — não precisam refetch e causavam flicker.
      if (event === "TOKEN_REFRESHED" || event === "USER_UPDATED") {
        return;
      }
      if (event === "SIGNED_OUT") {
        setUser(null);
        setLoading(false);
        return;
      }
      if (session?.user) {
        setTimeout(async () => {
          await fetchProfile(session.user);
          if (event === "SIGNED_IN") {
            const { error: refreshError } = await supabase.auth.refreshSession();
            if (refreshError) {
              console.warn("Erro ao renovar sessão:", refreshError.message);
            }
          }
        }, 0);
      }
    });

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) {
        fetchProfile(session.user);
      } else {
        // Sem sessão real → limpa cache também.
        setUser(null);
        setLoading(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const login = async (email: string, password: string): Promise<{ error?: string }> => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      return { error: error.message };
    }
    return {};
  };

  const logout = async () => {
    await supabase.auth.signOut();
    setUser(null);
  };

  const updatePassword = async (newPassword: string): Promise<{ error?: string }> => {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) return { error: error.message };

    // Marcar must_change_password como false
    if (user) {
      await supabase
        .from("profiles")
        .update({ must_change_password: false } as any)
        .eq("user_id", user.id);

      setUser({ ...user, mustChangePassword: false });
    }
    return {};
  };

  return (
    <AuthContext.Provider value={{ user, isAuthenticated: !!user, loading, login, logout, updatePassword }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
};
