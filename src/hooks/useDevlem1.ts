import { useQuery, useMutation, useQueryClient, type UseQueryOptions } from "@tanstack/react-query";
import devlem1, { Devlem1Error, type ListParams, type ListResponse } from "@/services/devlem1";

/**
 * Hook para listar registros IXC (POST com ixcsoft: listar)
 */
export function useDevlem1List<T = Record<string, unknown>>(
  key: string[],
  endpoint: string,
  params?: ListParams,
  options?: Omit<UseQueryOptions<ListResponse<T>, Devlem1Error>, "queryKey" | "queryFn">
) {
  return useQuery<ListResponse<T>, Devlem1Error>({
    queryKey: ["devlem1", ...key, params],
    queryFn: () => devlem1.listar<T>(endpoint, params),
    retry: (count, error) => {
      if (error.status === 401) return false;
      return count < 2;
    },
    ...options,
  });
}

/**
 * Hook para GET requests à API DEVLEM1
 */
export function useDevlem1Query<T = unknown>(
  key: string[],
  endpoint: string,
  options?: Omit<UseQueryOptions<T, Devlem1Error>, "queryKey" | "queryFn">
) {
  return useQuery<T, Devlem1Error>({
    queryKey: ["devlem1", ...key],
    queryFn: () => devlem1.get<T>(endpoint),
    retry: (count, error) => {
      if (error.status === 401) return false;
      return count < 2;
    },
    ...options,
  });
}

/**
 * Hook para mutations (POST/PUT/DELETE) à API DEVLEM1
 */
export function useDevlem1Mutation<TData = unknown, TBody = unknown>(
  method: "post" | "put" | "del",
  endpoint: string,
  invalidateKeys?: string[][]
) {
  const queryClient = useQueryClient();

  return useMutation<TData, Devlem1Error, TBody>({
    mutationFn: (body) =>
      method === "del"
        ? devlem1.del<TData>(endpoint)
        : devlem1[method]<TData>(endpoint, body),
    onSuccess: () => {
      invalidateKeys?.forEach((key) =>
        queryClient.invalidateQueries({ queryKey: ["devlem1", ...key] })
      );
    },
  });
}
