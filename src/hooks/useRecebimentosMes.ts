import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface FilialAgg {
  id: string;
  clientes: number;
  titulos: number;
  total: number;
}

export interface TipoRecebAgg {
  tipo: string;
  nome: string;
  titulos: number;
  total: number;
}

export interface ContaBancariaAgg {
  carteiraId: string;
  banco: string;
  empresa: string;
  agencia: string;
  conta: string;
  titular: string;
  nome: string;
  titulos: number;
  total: number;
}

export interface RecebimentosMesData {
  clientes: number;
  titulosRecebidos: number;
  totalRecebido: number;
  porFilial: FilialAgg[];
  porTipoRecebimento: TipoRecebAgg[];
  porContaBancaria: ContaBancariaAgg[];
}

interface Params {
  startDate: string;
  endDate: string;
  enabled?: boolean;
}

const STORAGE_PREFIX = "recebimentos-mes-cache:v3:";

function readCache(key: string): RecebimentosMesData | undefined {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return undefined;
    return {
      clientes: Number(parsed.clientes ?? 0),
      titulosRecebidos: Number(parsed.titulosRecebidos ?? 0),
      totalRecebido: Number(parsed.totalRecebido ?? 0),
      porFilial: Array.isArray(parsed.porFilial) ? parsed.porFilial : [],
      porTipoRecebimento: Array.isArray(parsed.porTipoRecebimento) ? parsed.porTipoRecebimento : [],
      porContaBancaria: Array.isArray(parsed.porContaBancaria) ? parsed.porContaBancaria : [],
    };
  } catch {
    return undefined;
  }
}

function writeCache(key: string, data: RecebimentosMesData) {
  try {
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(data));
  } catch {
    // ignore
  }
}

export function useRecebimentosMes({ startDate, endDate, enabled = true }: Params) {
  const cacheKey = `${startDate}|${endDate}`;
  const persisted = readCache(cacheKey);

  return useQuery<RecebimentosMesData>({
    queryKey: ["financeiro-recebimentos", startDate, endDate],
    enabled: enabled && !!startDate && !!endDate,
    // mostra dados antigos imediatamente; refetch acontece em background
    staleTime: 10 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    refetchOnWindowFocus: false,
    placeholderData: persisted,
    initialData: persisted,
    initialDataUpdatedAt: persisted ? 0 : undefined, // garante refetch em background
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("financeiro-recebimentos", {
        body: { startDate, endDate },
      });
      if (error) throw error;
      const payload: RecebimentosMesData = {
        clientes: Number(data?.clientes ?? 0),
        titulosRecebidos: Number(data?.titulosRecebidos ?? 0),
        totalRecebido: Number(data?.totalRecebido ?? 0),
        porFilial: Array.isArray(data?.porFilial) ? data.porFilial : [],
        porTipoRecebimento: Array.isArray(data?.porTipoRecebimento) ? data.porTipoRecebimento : [],
        porContaBancaria: Array.isArray(data?.porContaBancaria) ? data.porContaBancaria : [],
      };
      writeCache(cacheKey, payload);
      return payload;
    },
  });
}
