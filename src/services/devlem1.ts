import { supabase } from "@/integrations/supabase/client";

interface ListParams {
  qtype?: string;
  query?: string;
  page?: number;
  pagina?: number;
  rp?: number;
  sortname?: string;
  sortorder?: "asc" | "desc";
  grid_param?: string;
}
...
export const devlem1 = {
  listar,
  get: <T = unknown>(endpoint: string) => proxyRequest<T>(endpoint, "GET"),
  post: <T = unknown>(endpoint: string, body?: unknown) => proxyRequest<T>(endpoint, "POST", body),
  put: <T = unknown>(endpoint: string, body?: unknown) => proxyRequest<T>(endpoint, "PUT", body),
  del: <T = unknown>(endpoint: string) => proxyRequest<T>(endpoint, "DELETE"),

  clientes: (params?: ListParams) => listar("/cliente", params),
  contratos: (params?: ListParams) => listar("/cliente_contrato", params),
  planosVenda: (params?: ListParams) => listar("/vd_contratos", params),
  filiais: (params?: ListParams) => listar("/filial", params),
  funcionarios: async (params?: ListParams) => {
    try {
      return await listar("/funcionarios", params);
    } catch {
      console.warn("[devlem1] /funcionarios falhou, tentando /funcionario...");
      return listar("/funcionario", params);
    }
  },
  vendedores: (params?: ListParams) => listar("/vendedor", params),
  // Atendimentos (tickets de Suporte → Atendimentos no IXC) = /su_ticket
  // (NÃO confundir com /su_oss_chamado, que é Ordens de Serviço)
  atendimentos: async (params?: ListParams) => {
    const normalizedParams: ListParams = {
      ...params,
      page: params?.page ?? params?.pagina ?? 1,
      rp: params?.rp ?? 5000,
      sortname: params?.sortname ?? "id",
      sortorder: params?.sortorder ?? "desc",
    };

    console.log("[devlem1.atendimentos] → chamando /su_ticket com params:", normalizedParams);
    const data = await listar("/su_ticket", normalizedParams);
    console.log("[devlem1.atendimentos] ← total:", data?.total);
    console.log("[devlem1.atendimentos] ← registros.length:", data?.registros?.length ?? 0);

    if (data?.registros?.[0]) {
      console.log(
        "[devlem1.atendimentos] ← campos do primeiro registro:",
        Object.keys(data.registros[0] as Record<string, unknown>)
      );
      console.log(
        "[devlem1.atendimentos] ← primeiro registro completo:",
        JSON.stringify(data.registros[0], null, 2)
      );
    }

    return data;
  },
  assuntosAtendimento: (params?: ListParams) => listar("/su_ticket_assunto", params),
};

export type { ListParams, ListResponse };
export default devlem1;
