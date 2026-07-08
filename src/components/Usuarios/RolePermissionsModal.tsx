import { useEffect, useMemo, useState } from "react";
import { Save, Shield } from "lucide-react";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  CONFIGURABLE_SIDEBAR_ITEMS,
  CONFIGURABLE_DASHBOARD_CARDS,
  CONFIGURABLE_PAGE_TABS,
} from "@/services/rolePermissions";
import { useAllRolePermissions, useUpsertRolePermissions } from "@/hooks/useRolePermissions";
import type { UserRole } from "@/contexts/AuthContext";
import { glassCardClass, pillButtonClass } from "@/lib/theme";
import ModalCloseButton from "@/components/ModalCloseButton";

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

interface Props {
  open: boolean;
  onClose: () => void;
}

const RolePermissionsModal = ({ open, onClose }: Props) => {
  const { data: allPerms, isLoading } = useAllRolePermissions();
  const upsert = useUpsertRolePermissions();

  const [selectedRole, setSelectedRole] = useState<UserRole>("comercial");
  const [sidebarItems, setSidebarItems] = useState<string[]>([]);
  const [dashboardCards, setDashboardCards] = useState<string[]>([]);
  const [hiddenTabs, setHiddenTabs] = useState<Record<string, string[]>>({});
  const [saving, setSaving] = useState(false);

  const currentPerm = useMemo(
    () => allPerms?.find((p) => p.role === selectedRole),
    [allPerms, selectedRole]
  );

  useEffect(() => {
    setSidebarItems(currentPerm?.sidebar_items ?? []);
    setDashboardCards(currentPerm?.dashboard_cards ?? []);
    setHiddenTabs(currentPerm?.hidden_tabs ?? {});
  }, [currentPerm]);

  if (!open) return null;

  const toggle = (arr: string[], setArr: (v: string[]) => void, id: string) => {
    setArr(arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]);
  };

  const toggleTab = (pageKey: string, tabId: string) => {
    setHiddenTabs((prev) => {
      const current = prev[pageKey] ?? [];
      const next = current.includes(tabId)
        ? current.filter((x) => x !== tabId)
        : [...current, tabId];
      const copy = { ...prev };
      if (next.length === 0) delete copy[pageKey];
      else copy[pageKey] = next;
      return copy;
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await upsert.mutateAsync({
        role: selectedRole,
        sidebar_items: sidebarItems,
        dashboard_cards: dashboardCards,
        hidden_tabs: hiddenTabs,
      });
      toast.success(`Permissões do perfil "${selectedRole}" atualizadas.`);
    } catch (e) {
      toast.error("Erro ao salvar permissões.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-fade-in">
      <div className={glassCardClass + " w-full max-w-2xl max-h-[90vh] overflow-y-auto !p-6"}>
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/10">
              <Shield className="h-4 w-4 text-cyan-400" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-50">Gestão de perfil</h2>
              <p className="text-xs text-slate-400">
                Defina o que cada perfil pode acessar.
              </p>
            </div>
          </div>
          <ModalCloseButton onClick={onClose} label="Fechar" />
        </div>

        {/* Seletor de role */}
        <div className="mb-5">
          <Label className="text-xs text-slate-400 mb-2 block">Perfil</Label>
          <div className="flex flex-wrap gap-2">
            {ROLES.map((r) => (
              <button
                key={r.value}
                onClick={() => setSelectedRole(r.value)}
                className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
                  selectedRole === r.value
                    ? "bg-cyan-500/20 border-cyan-400/50 text-cyan-300"
                    : "border-white/10 text-slate-400 hover:text-white hover:bg-white/5"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>

        {isLoading ? (
          <p className="text-sm text-slate-400">Carregando...</p>
        ) : (
          <div className="space-y-5">
            {/* Sidebar */}
            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
              <h3 className="text-sm font-semibold text-slate-100 mb-1">Menu lateral</h3>
              <p className="text-[11px] text-slate-500 mb-3">
                Admin enxerga tudo. IXC e Fiberschool são globais (links externos).
              </p>
              <div className="space-y-2">
                {CONFIGURABLE_SIDEBAR_ITEMS.map((item) => (
                  <label
                    key={item.id}
                    className="flex items-center gap-3 cursor-pointer rounded-lg px-2 py-1.5 hover:bg-white/5"
                  >
                    <Checkbox
                      checked={sidebarItems.includes(item.id)}
                      onCheckedChange={() => toggle(sidebarItems, setSidebarItems, item.id)}
                    />
                    <span className="text-sm text-slate-200">{item.label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Cards do Principal */}
            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
              <h3 className="text-sm font-semibold text-slate-100 mb-1">
                Cards do menu Principal
              </h3>
              <p className="text-[11px] text-slate-500 mb-3">
                Marque quais blocos aparecem na tela principal.
              </p>
              <div className="space-y-2">
                {CONFIGURABLE_DASHBOARD_CARDS.map((item) => (
                  <label
                    key={item.id}
                    className="flex items-center gap-3 cursor-pointer rounded-lg px-2 py-1.5 hover:bg-white/5"
                  >
                    <Checkbox
                      checked={dashboardCards.includes(item.id)}
                      onCheckedChange={() => toggle(dashboardCards, setDashboardCards, item.id)}
                    />
                    <span className="text-sm text-slate-200">{item.label}</span>
                  </label>
                ))}
              </div>
            </div>

            {/* Abas visíveis por página */}
            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
              <h3 className="text-sm font-semibold text-slate-100 mb-1">
                Abas das páginas
              </h3>
              <p className="text-[11px] text-slate-500 mb-3">
                Marque as abas que devem ser <span className="text-slate-300 font-medium">ocultadas</span> para este perfil. Admin sempre enxerga todas.
              </p>
              <div className="space-y-4">
                {CONFIGURABLE_PAGE_TABS.map((page) => (
                  <div key={page.pageKey}>
                    <div className="text-xs font-semibold text-cyan-300 mb-1.5">
                      {page.pageLabel}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 pl-1">
                      {page.tabs.map((tab) => {
                        const hidden = (hiddenTabs[page.pageKey] ?? []).includes(tab.id);
                        return (
                          <label
                            key={tab.id}
                            className="flex items-center gap-2 cursor-pointer rounded-lg px-2 py-1 hover:bg-white/5"
                          >
                            <Checkbox
                              checked={hidden}
                              onCheckedChange={() => toggleTab(page.pageKey, tab.id)}
                            />
                            <span className="text-xs text-slate-300">Ocultar “{tab.label}”</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        <div className="mt-6 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-full border border-white/10 px-4 py-1.5 text-xs text-slate-300 hover:bg-white/5"
          >
            Cancelar
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className={pillButtonClass + " flex items-center gap-1.5"}
          >
            <Save className="h-3 w-3" />
            {saving ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default RolePermissionsModal;
