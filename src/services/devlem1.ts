const BASE_URL = "https://sistemak2.com.br/webservice/v1";

const API_TOKEN = import.meta.env.VITE_DEVLEM1_TOKEN ?? "";

// IXC uses Basic Auth with "token_id:token_hash" base64-encoded
const getAuthHeader = () => `Basic ${btoa(API_TOKEN)}`;

interface ListParams {
  qtype?: string;
  query?: string;
  page?: number;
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

interface RequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  timeout?: number;
}

const log = (direction: "REQ" | "RES" | "ERR", url: string, data?: unknown) => {
  const ts = new Date().toISOString();
  if (direction === "ERR") {
    console.error(`[DEVLEM1 ${direction}] ${ts} ${url}`, data);
  } else {
    console.log(`[DEVLEM1 ${direction}] ${ts} ${url}`, data ?? "");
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

async function request<T = unknown>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, headers = {}, timeout = 30000 } = options;

  const url = `${BASE_URL}${endpoint}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  log("REQ", `${method} ${url}`, body);

  try {
    const res = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: getAuthHeader(),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (!res.ok) {
      const errorBody = await res.text().catch(() => "");
      log("ERR", `${method} ${url}`, { status: res.status, body: errorBody });

      if (res.status === 401) {
        throw new Devlem1Error("Autenticação falhou. Verifique o token da API DEVLEM1.", 401);
      }
      if (res.status >= 500) {
        throw new Devlem1Error("Erro interno no servidor DEVLEM1.", res.status);
      }
      throw new Devlem1Error(`Erro na API DEVLEM1: ${res.status}`, res.status);
    }

    const data = (await res.json()) as T;
    log("RES", `${method} ${url}`, data);
    return data;
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof Devlem1Error) throw err;
    if ((err as Error).name === "AbortError") {
      log("ERR", `${method} ${url}`, "TIMEOUT");
      throw new Devlem1Error("Timeout na requisição à API DEVLEM1.", 408);
    }
    log("ERR", `${method} ${url}`, err);
    throw new Devlem1Error("Falha de conexão com a API DEVLEM1.", 0);
  }
}

// ---- IXC-style list (POST with ixcsoft: listar header) ----

function listar<T = Record<string, unknown>>(
  endpoint: string,
  params: ListParams = {}
): Promise<ListResponse<T>> {
  const body = {
    qtype: params.qtype ?? "id",
    query: params.query ?? "",
    ession: "1",
    sortname: params.sortname ?? "id",
    sortorder: params.sortorder ?? "asc",
    rp: String(params.rp ?? 20),
    page: String(params.page ?? 1),
    grid_param: params.grid_param ?? "[]",
  };

  return request<ListResponse<T>>(endpoint, {
    method: "POST",
    body,
    headers: { ixcsoft: "listar" },
  });
}

// ---- Endpoints reutilizáveis ----

export const devlem1 = {
  /** Listar registros (padrão IXC) */
  listar,

  /** GET genérico */
  get: <T = unknown>(endpoint: string) => request<T>(endpoint),

  /** POST genérico */
  post: <T = unknown>(endpoint: string, body?: unknown) =>
    request<T>(endpoint, { method: "POST", body }),

  /** PUT genérico */
  put: <T = unknown>(endpoint: string, body?: unknown) =>
    request<T>(endpoint, { method: "PUT", body }),

  /** DELETE genérico */
  del: <T = unknown>(endpoint: string) =>
    request<T>(endpoint, { method: "DELETE" }),

  // ---- Atalhos para endpoints comuns ----

  clientes: (params?: ListParams) => listar("/cliente", params),
  contratos: (params?: ListParams) => listar("/cliente_contrato", params),
  planosVenda: (params?: ListParams) => listar("/vd_contratos", params),
  filiais: (params?: ListParams) => listar("/filial", params),
  funcionarios: (params?: ListParams) => listar("/funcionario", params),
};

export type { ListParams, ListResponse };
export default devlem1;
