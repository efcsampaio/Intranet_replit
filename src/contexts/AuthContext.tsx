import { createContext, useContext, useState, ReactNode } from "react";

export type UserRole = "admin" | "comercial" | "suporte" | "financeiro" | "rh";

interface User {
  name: string;
  email: string;
  initials: string;
  department: string;
  role: UserRole;
  permissions: string[];
}

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  login: (email: string, password: string) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | null>(null);

const STORAGE_KEY = "k2_auth_user";

// "ponto" está reservado para um futuro módulo de controle de ponto na intranet
const ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  admin: ["home", "ixc", "ponto", "elearning", "vendas", "historico", "settings", "announcements"],
  comercial: ["home", "ixc", "vendas", "elearning", "historico"],
  suporte: ["home", "ixc", "ponto", "elearning", "historico"],
  financeiro: ["home", "ixc", "historico"],
  rh: ["home", "ponto", "elearning", "historico"],
};

function resolveRoleFromEmail(email: string): UserRole {
  const lower = email.toLowerCase();
  if (lower.includes("admin")) return "admin";
  if (lower.includes("comercial")) return "comercial";
  if (lower.includes("suporte")) return "suporte";
  if (lower.includes("financeiro")) return "financeiro";
  if (lower.includes("rh")) return "rh";
  return "comercial";
}

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [user, setUser] = useState<User | null>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  const login = (email: string, _password: string) => {
    const role = resolveRoleFromEmail(email);
    const permissions = ROLE_PERMISSIONS[role];
    const mockUser: User = {
      name: "João Silva",
      email: email || "joao@k2network.com.br",
      initials: "JS",
      department: "Comercial",
      role,
      permissions,
    };
    setUser(mockUser);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(mockUser));
  };

  const logout = () => {
    setUser(null);
    localStorage.removeItem(STORAGE_KEY);
  };

  return (
    <AuthContext.Provider value={{ user, isAuthenticated: !!user, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
};
