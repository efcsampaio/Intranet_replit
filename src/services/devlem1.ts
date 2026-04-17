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

interface ListResponse<T = Record<string, unknown>> {
  page: string;
  total: string | number;
  registros: T[];
}

const log = (direction: "REQ" | "RES" | "ERR", endpoint: string, data?: unknown) => {
  const ts = new Date().toISOString();
  if (direction === "ERR") {
    console.error(`[DEVLEM1 ${direction}] ${ts} ${endpoint}`, data);
  } else {
    console.log(`[DEVLEM1 ${direction}] ${ts} ${endpoint}`, data ?? "");
  }
};

export class Devlem1Error extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "Devlem1Error";
    this.status = status;
  }
}

async function proxyRequest<T = unknown>(
  endpoint: string,
  method: string = "GET",
  body?: unknown,
  extraHeaders?: Record<string, string>
): Promise<T> {
  log("REQ", `${method} ${endpoint}`, body);

  const { data, error } = await supabase.functions.invoke("devlem1-proxy", {
    body: { endpoint, method, body, headers: extraHeaders },
  });

  if (error) {
    log("ERR", endpoint, error);
    throw new Devlem1Error(error.message || "Erro na comunicação com proxy", 500);
  }

  log("RES", endpoint, data);
  return data as T;
}

function listar<T = Record<string, unknown>>(
  endpoint: string,
  params: ListParams = {}
): Promise<ListResponse<T>> {
  const body = {
    qtype: params.qtype ?? "id",
    query: params.query ?? "",
    session: "1",
    sortname: params.sortname ?? "id",
    sortorder: params.sortorder ?? "asc",
    rp: String(params.rp ?? 20),
    page: String(params.page ?? params.pagina ?? 1),
    grid_param: params.grid_param ?? "[]",
  };

  return proxyRequest<ListResponse<T>>(endpoint, "POST", body, { ixcsoft: "listar" });
}

export const devlem1 = {
  listar,
  get: <T = unknown>(endpoint: string) => proxyRequest<T>(endpoint, "GET"),
  post: <T = unknown>(endpoint: string, body?: unknown) => proxyRequest<T>(endpoint, "POST", body),
  put: <T = unknown>(endpoint: string, body?: unknown) => proxyRequest<T>(endpoint, "PUT", body),
  del: <T = unknown>(endpoint: string) => proxyRequest<T>(endpoint, "DELETE"),

  clientes: (params?: ListParams) => listar("/cliente", params),
  enderecos: (params?: ListParams) => listar("/cliente_endereco", params),
  condominios: (params?: ListParams) => listar("/cliente_condominio", params),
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
  atendimentos: async (params?: ListParams) => {
    const normalizedParams: ListParams = {
      ...params,
      rp: params?.rp ?? 5000,
      pagina: params?.pagina ?? params?.page ?? 1,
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
  ticketAssuntos: (params?: ListParams) => listar("/su_ticket_assunto", params),
};

export type { ListParams, ListResponse };
export default devlem1;
