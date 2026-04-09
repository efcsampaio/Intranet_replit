const BASE_URL = "https://devlem1.k2network.com.br"; // adjust if different

const API_TOKEN = import.meta.env.VITE_DEVLEM1_TOKEN ?? "";

interface RequestOptions {
  method?: string;
  body?: unknown;
  params?: Record<string, string>;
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
  const { method = "GET", body, params, timeout = 30000 } = options;

  const url = new URL(`${BASE_URL}${endpoint}`);
  if (params) {
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);

  log("REQ", `${method} ${url.toString()}`, body);

  try {
    const res = await fetch(url.toString(), {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${API_TOKEN}`,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    clearTimeout(timer);

    if (!res.ok) {
      const errorBody = await res.text().catch(() => "");
      log("ERR", `${method} ${url.toString()}`, { status: res.status, body: errorBody });

      if (res.status === 401) {
        throw new Devlem1Error("Autenticação falhou. Verifique o token da API DEVLEM1.", 401);
      }
      if (res.status >= 500) {
        throw new Devlem1Error("Erro interno no servidor DEVLEM1.", res.status);
      }
      throw new Devlem1Error(`Erro na API DEVLEM1: ${res.status}`, res.status);
    }

    const data = (await res.json()) as T;
    log("RES", `${method} ${url.toString()}`, data);
    return data;
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof Devlem1Error) throw err;
    if ((err as Error).name === "AbortError") {
      log("ERR", `${method} ${url.toString()}`, "TIMEOUT");
      throw new Devlem1Error("Timeout na requisição à API DEVLEM1.", 408);
    }
    log("ERR", `${method} ${url.toString()}`, err);
    throw new Devlem1Error("Falha de conexão com a API DEVLEM1.", 0);
  }
}

// ---- Endpoints reutilizáveis ----

export const devlem1 = {
  /** GET genérico */
  get: <T = unknown>(endpoint: string, params?: Record<string, string>) =>
    request<T>(endpoint, { params }),

  /** POST genérico */
  post: <T = unknown>(endpoint: string, body?: unknown) =>
    request<T>(endpoint, { method: "POST", body }),

  /** PUT genérico */
  put: <T = unknown>(endpoint: string, body?: unknown) =>
    request<T>(endpoint, { method: "PUT", body }),

  /** DELETE genérico */
  del: <T = unknown>(endpoint: string) =>
    request<T>(endpoint, { method: "DELETE" }),
};

export default devlem1;
