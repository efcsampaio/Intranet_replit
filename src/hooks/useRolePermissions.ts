import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { rolePermissionsService, type RolePermissionRecord } from "@/services/rolePermissions";
import type { UserRole } from "@/contexts/AuthContext";

export function useAllRolePermissions() {
  return useQuery({
    queryKey: ["role_permissions_all"],
    queryFn: () => rolePermissionsService.listAll(),
    staleTime: 60 * 1000,
  });
}

export function useRolePermissions(role: UserRole | null | undefined) {
  return useQuery({
    queryKey: ["role_permissions", role],
    queryFn: () => (role ? rolePermissionsService.getByRole(role) : null),
    enabled: !!role,
    staleTime: 60 * 1000,
  });
}

export function useUpsertRolePermissions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: RolePermissionRecord) => rolePermissionsService.upsert(input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["role_permissions_all"] });
      qc.invalidateQueries({ queryKey: ["role_permissions"] });
    },
  });
}
