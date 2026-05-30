import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { MapPin, Loader2, Filter, X, Zap } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import {
  MapContainer,
  TileLayer,
  CircleMarker,
  Marker,
  Polyline,
  Tooltip,
  Popup,
  useMap,
} from "react-leaflet";
import L, { type LatLngBoundsExpression } from "leaflet";
import "leaflet/dist/leaflet.css";
import { sliceLineAroundPoint, closestFractionOnLine, type Coord } from "@/lib/geo";
import { NapDetailContent } from "@/components/dev/NapDetailSheet";
import { useAuth } from "@/contexts/AuthContext";
import { NAP_MONITOR_EMAILS } from "@/config/devFlags";

type NapResumo = {
  prefixo_nap: string;
  total_clientes_nap?: number | null;
  total_ativos?: number | null;
  cancelados_ultimo_ano?: number | null;
  capacidade?: number | null;
  ocupacao_pct: number | null;
  status_cor: "verde" | "amarelo" | "vermelho" | "roxo" | "azul";
  bairros?: string[] | null;
  qtd_ruas?: number | null;
  numero_nap?: string | number | null;
};

type NapRua = {
  prefixo_nap: string;
  rua: string;
  bairro: string;
  qtd_clientes_na_rua: number;
};

type NapCoord = {
  prefixo_nap: string;
  lat: number;
  lng: number;
};

type NapFaixa = {
  prefixo_nap: string;
  rua: string;
  bairro: string | null;
  numero_ini: number | null;
  numero_fim: number | null;
  osm_id: number | null;
};

type RuaOsm = {
  osm_id: number;
  nome: string;
  bairro: string | null;
  coords: Coord[];
};

type NapPlot = NapResumo & {
  lat: number;
  lng: number;
  ruaPrincipal: string;
  bairroPrincipal: string;
  numero_ini: number | null;
  numero_fim: number | null;
  osm_id: number | null;
};

const corHex: Record<NapResumo["status_cor"], string> = {
  verde: "#10b981",
  amarelo: "#f59e0b",
  vermelho: "#ef4444",
  roxo: "#a855f7",
  azul: "#3b82f6",
};

const corLabel: Record<NapResumo["status_cor"], string> = {
  verde: "Saudável",
  amarelo: "Atenção",
  vermelho: "Crítico",
  roxo: "Sem logins",
  azul: "Ativa sem clientes",
};

// Comprimento aproximado do trecho de rua pintado por NAP, em metros
const NAP_SEGMENT_METERS = 70;

function normalizeText(value: string | null | undefined) {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

// Limites absolutos por capacidade (saudavel = até X, atenção = até Y, crítico = acima de Y)
// 8p:  saudável ≤4, atenção 5-6, crítico >6
// 16p: saudável ≤10, atenção 11-14, crítico >14
// 24p: saudável ≤20, atenção 21-23, crítico >23
const LIMITES_CAPACIDADE: Record<number, { saudavel: number; atencao: number }> = {
  8: { saudavel: 4, atencao: 6 },
  16: { saudavel: 10, atencao: 14 },
  24: { saudavel: 20, atencao: 23 },
};

function statusFromOccupation(
  totalAtivos: number,
  capacidade: number,
  ocupacaoPct: number | null,
  canceladosUltimoAno: number = 0,
): NapResumo["status_cor"] {
  if ((totalAtivos ?? 0) <= 0) {
    // Caixa ativa (já teve clientes que cancelaram) mas hoje sem nenhum ativo
    if ((canceladosUltimoAno ?? 0) > 0) return "azul";
    return "roxo";
  }
  const lim = LIMITES_CAPACIDADE[capacidade];
  if (lim) {
    if (totalAtivos > lim.atencao) return "vermelho";
    if (totalAtivos > lim.saudavel) return "amarelo";
    return "verde";
  }
  // Fallback por percentual (médio das 3 capacidades: ~65% saudável, ~86% atenção)
  const pct = ocupacaoPct ?? (capacidade > 0 ? (totalAtivos / capacidade) * 100 : 0);
  if (pct > 86) return "vermelho";
  if (pct > 65) return "amarelo";
  return "verde";
}

async function fetchAllRows(table: string, columns = "*", orderColumn?: string) {
  const all: any[] = [];
  const pageLimit = 1000;

  for (let from = 0; ; from += pageLimit) {
    let query = supabase.from(table as any).select(columns) as any;
    if (orderColumn) query = query.order(orderColumn, { ascending: true });
    const { data, error } = await query.range(from, from + pageLimit - 1);
    if (error) return { data: all, error };

    const batch = (data as any[]) || [];
    all.push(...batch);
    if (batch.length < pageLimit) break;
  }

  return { data: all, error: null };
}

function FitBounds({
  bounds,
  isFiltered,
}: {
  bounds: LatLngBoundsExpression | null;
  isFiltered: boolean;
}) {
  const map = useMap();
  useEffect(() => {
    if (!bounds) return;
    const b = bounds as [[number, number], [number, number]];
    const isSinglePoint =
      Array.isArray(b) &&
      b[0][0] === b[1][0] &&
      b[0][1] === b[1][1];
    if (isSinglePoint) {
      map.setView(b[0] as [number, number], 18, { animate: true });
    } else {
      map.flyToBounds(bounds, {
        padding: [40, 40],
        maxZoom: isFiltered ? 18 : 16,
        duration: 0.6,
      });
    }
  }, [bounds, isFiltered, map]);
  return null;
}

export default function DevMapaLeve() {
  const { user } = useAuth();
  const userEmail = user?.email?.toLowerCase() ?? "";
  const isAdmin = (user as any)?.role === "admin";
  const isDev = NAP_MONITOR_EMAILS.includes(userEmail);
  const canEditCapacity = isAdmin || isDev;

  const [resumos, setResumos] = useState<NapResumo[]>([]);
  const [ruas, setRuas] = useState<NapRua[]>([]);
  const [coords, setCoords] = useState<NapCoord[]>([]);
  const [faixas, setFaixas] = useState<NapFaixa[]>([]);
  const [ruasOsm, setRuasOsm] = useState<RuaOsm[]>([]);
  const [loading, setLoading] = useState(true);
  const [bairroFiltro, setBairroFiltro] = useState<string>("__all__");
  const [busca, setBusca] = useState("");
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const [geocodLoading, setGeocodLoading] = useState(false);
  const [geocodStats, setGeocodStats] = useState<{
    feitos: number;
    total: number;
  }>({ feitos: 0, total: 0 });
  const [napsSemGeo, setNapsSemGeo] = useState<number>(0);
  const [ixcStats, setIxcStats] = useState<{ ativos: number; comNap: number } | null>(null);
  const [selectedNap, setSelectedNap] = useState<string | null>(null);
  const [napAlarmes, setNapAlarmes] = useState<Set<string>>(new Set());

  useEffect(() => {
    let canceled = false;
    (async () => {
      const { data } = await supabase
        .from("nap_monitor_alarms" as any)
        .select("prefixo_nap")
        .is("resolvido_em", null);
      if (canceled) return;
      setNapAlarmes(new Set(((data as any[]) || []).map((r) => r.prefixo_nap)));
    })();
    const ch = supabase
      .channel("nap-monitor-alarms")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "nap_monitor_alarms" }, (payload: any) => {
        const pref = payload?.new?.prefixo_nap;
        if (!pref) return;
        setNapAlarmes((s) => new Set(s).add(pref));
        toast({
          title: "🚨 NAP totalmente offline",
          description: `NAP ${pref} — ${payload.new.ativos_total} clientes ativos caíram simultaneamente.`,
          variant: "destructive",
        });
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "nap_monitor_alarms" }, (payload: any) => {
        if (payload?.new?.resolvido_em) {
          const pref = payload.new.prefixo_nap;
          setNapAlarmes((s) => { const n = new Set(s); n.delete(pref); return n; });
        }
      })
      .subscribe();
    return () => { canceled = true; supabase.removeChannel(ch); };
  }, []);

  async function loadAll() {
    setLoading(true);
    const [r1, r2, r3, r4, r5, r6, r7] = await Promise.all([
      fetchAllRows("nap_ocupacao", "*", "numero_nap"),
      fetchAllRows("nap_ruas", "*"),
      fetchAllRows("nap_coords", "*", "prefixo_nap"),
      supabase
        .from("nap_geocode" as any)
        .select("prefixo_nap", { count: "exact", head: true })
        .not("latitude", "is", null),
      supabase.from("nap_ocupacao" as any).select("numero_nap", { count: "exact", head: true }),
      fetchAllRows("nap_faixa_numeracao", "prefixo_nap,rua,bairro,numero_ini,numero_fim,osm_id"),
      fetchAllRows("rua_osm", "osm_id,nome,bairro,coords"),
    ]);
    if (r1.error) console.error(r1.error);
    if (r2.error) console.error(r2.error);
    if (r3.error) console.error(r3.error);
    if (r6.error) console.error(r6.error);
    if (r7.error) console.error(r7.error);
    setResumos(((r1.data as any[]) || []).map((r: any) => ({
      prefixo_nap: String(r.numero_nap ?? ""),
      numero_nap: r.numero_nap,
      total_clientes_nap: r.total_ativos ?? 0,
      total_ativos: r.total_ativos ?? 0,
      cancelados_ultimo_ano: r.cancelados_ultimo_ano ?? 0,
      capacidade: r.capacidade ?? 16,
      ocupacao_pct: r.ocupacao_pct ?? 0,
      status_cor: statusFromOccupation(r.total_ativos ?? 0, r.capacidade ?? 16, r.ocupacao_pct ?? null, r.cancelados_ultimo_ano ?? 0),
      bairros: null,
      qtd_ruas: null,
    })).filter((r) => r.prefixo_nap));
    setRuas((r2.data as any) || []);
    setCoords((r3.data as any) || []);
    setFaixas((r6.data as any) || []);
    setRuasOsm(((r7.data as any) || []).map((r: any) => ({
      ...r,
      coords: Array.isArray(r.coords) ? r.coords : [],
    })));
    setGeocodStats({ feitos: r4.count || 0, total: r5.count || 0 });
    const { count: semGeoCount } = await supabase
      .from("naps")
      .select("*", { count: "exact", head: true })
      .is("lat", null);
    setNapsSemGeo(semGeoCount || 0);

    // Contador IXC: logins ativos x ativos vinculados a alguma NAP
    const [{ count: ativos }, { count: comNap }] = await Promise.all([
      supabase.from("clientes_ixc").select("*", { count: "exact", head: true }).eq("status_internet", "A"),
      supabase.from("clientes_ixc").select("*", { count: "exact", head: true }).eq("status_internet", "A").not("prefixo_nap", "is", null),
    ]);
    setIxcStats({ ativos: ativos || 0, comNap: comNap || 0 });

    setLoading(false);
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function rodarGeocode() {
    setGeocodLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("geocodificar-naps");
      if (error) throw error;
      toast({
        title: "Lote geocodificado",
        description: `Processados: ${data.processados} • OK: ${data.geocodificados} • Sem resultado: ${data.sem_resultado} • Restante: ${data.total_restante}`,
      });
      await loadAll();
    } catch (e: any) {
      toast({
        title: "Erro ao geocodificar",
        description: e.message || String(e),
        variant: "destructive",
      });
    } finally {
      setGeocodLoading(false);
    }
  }


  const ruasPorNap = useMemo(() => {
    const map = new Map<string, NapRua[]>();
    ruas.forEach((r) => {
      const arr = map.get(r.prefixo_nap) || [];
      arr.push(r);
      map.set(r.prefixo_nap, arr);
    });
    map.forEach((arr) =>
      arr.sort((a, b) => b.qtd_clientes_na_rua - a.qtd_clientes_na_rua)
    );
    return map;
  }, [ruas]);

  const coordsMap = useMemo(() => {
    const m = new Map<string, NapCoord>();
    coords.forEach((c) => m.set(c.prefixo_nap, c));
    return m;
  }, [coords]);

  // Faixa de numeração por (prefixo_nap, rua) — e fallback só por prefixo_nap
  const faixaPorNapRua = useMemo(() => {
    const m = new Map<string, NapFaixa>();
    faixas.forEach((f) => {
      m.set(`${f.prefixo_nap}::${(f.rua || "").toLowerCase()}`, f);
    });
    return m;
  }, [faixas]);

  const faixaPorNap = useMemo(() => {
    const m = new Map<string, NapFaixa>();
    faixas.forEach((f) => {
      if (!m.has(f.prefixo_nap)) m.set(f.prefixo_nap, f);
    });
    return m;
  }, [faixas]);

  /**
   * Prioridade de coordenada para uma NAP:
   * 1) naps.latitude/longitude (coordenada real da caixa) — quando essas
   *    colunas forem preenchidas no futuro, basta expor no resumo e o mapa
   *    já passa a usá-las.
   * 2) nap_coords (cliente representativo — DISTINCT ON menor id_cliente).
   * 3) Sem coordenada → NAP é ocultada do mapa e contabilizada no card lateral.
   */
  function resolveCoord(n: NapResumo): { lat: number; lng: number } | null {
    const napAny = n as any;
    if (
      typeof napAny.latitude === "number" &&
      typeof napAny.longitude === "number"
    ) {
      return { lat: napAny.latitude, lng: napAny.longitude };
    }
    const c = coordsMap.get(n.prefixo_nap);
    if (c && c.lat != null && c.lng != null) {
      return { lat: c.lat, lng: c.lng };
    }
    return null;
  }

  const bairrosDistintos = useMemo(() => {
    const s = new Set<string>();
    ruas.forEach((r) => r.bairro && s.add(r.bairro));
    return Array.from(s).sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [ruas]);

  // NAPs com coordenadas + dados principais
  const napsPlot: NapPlot[] = useMemo(() => {
    return resumos
      .map((n) => {
        const c = resolveCoord(n);
        if (!c) return null;
        const ruasN = ruasPorNap.get(n.prefixo_nap) || [];
        const principal = ruasN[0];
        const ruaP = principal?.rua || "";
        const faixa =
          faixaPorNapRua.get(`${n.prefixo_nap}::${ruaP.toLowerCase()}`) ||
          faixaPorNap.get(n.prefixo_nap) ||
          null;
        return {
          ...n,
          lat: c.lat,
          lng: c.lng,
          ruaPrincipal: ruaP || "—",
          bairroPrincipal:
            principal?.bairro || (n.bairros && n.bairros[0]) || "—",
          numero_ini: faixa?.numero_ini ?? null,
          numero_fim: faixa?.numero_fim ?? null,
          osm_id: faixa?.osm_id ?? null,
        } as NapPlot;
      })
      .filter((x): x is NapPlot => x !== null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumos, coordsMap, ruasPorNap, faixaPorNapRua, faixaPorNap]);


  const napsFiltrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const bairroNormalizado = normalizeText(bairroFiltro);
    return napsPlot.filter((n) => {
      if (bairroFiltro !== "__all__") {
        const ruasN = ruasPorNap.get(n.prefixo_nap) || [];
        const bairrosNap = [...ruasN.map((r) => r.bairro), n.bairroPrincipal, ...(n.bairros ?? [])];
        if (!bairrosNap.some((b) => normalizeText(b) === bairroNormalizado)) return false;
      }
      if (q) {
        const matchNap = n.prefixo_nap.toLowerCase().includes(q);
        const ruasN = ruasPorNap.get(n.prefixo_nap) || [];
        const matchRua = ruasN.some((r) => r.rua.toLowerCase().includes(q));
        if (!matchNap && !matchRua) return false;
      }
      return true;
    });
  }, [napsPlot, ruasPorNap, bairroFiltro, busca]);

  const bounds = useMemo<LatLngBoundsExpression | null>(() => {
    if (napsFiltrados.length === 0) return null;
    const lats = napsFiltrados.map((n) => n.lat);
    const lngs = napsFiltrados.map((n) => n.lng);
    return [
      [Math.min(...lats), Math.min(...lngs)],
      [Math.max(...lats), Math.max(...lngs)],
    ];
  }, [napsFiltrados]);

  const totais = useMemo(
    () => ({
      total: napsFiltrados.length,
      verde: napsFiltrados.filter((r) => r.status_cor === "verde").length,
      amarelo: napsFiltrados.filter((r) => r.status_cor === "amarelo").length,
      vermelho: napsFiltrados.filter((r) => r.status_cor === "vermelho").length,
      roxo: napsFiltrados.filter((r) => r.status_cor === "roxo").length,
      azul: napsFiltrados.filter((r) => r.status_cor === "azul").length,
    }),
    [napsFiltrados]
  );

  // ordenar para render: críticos por cima
  const napsRender = useMemo(() => {
    const order = { roxo: 0, azul: 1, verde: 2, amarelo: 3, vermelho: 4 } as const;
    return [...napsFiltrados].sort(
      (a, b) => order[a.status_cor] - order[b.status_cor]
    );
  }, [napsFiltrados]);

  // Indexa rua_osm por osm_id
  const ruaOsmById = useMemo(() => {
    const m = new Map<number, RuaOsm>();
    ruasOsm.forEach((r) => m.set(Number(r.osm_id), r));
    return m;
  }, [ruasOsm]);

  // Indexa rua_osm por nome normalizado (várias ruas podem ter o mesmo nome — partes)
  const ruaOsmByNome = useMemo(() => {
    const m = new Map<string, RuaOsm[]>();
    ruasOsm.forEach((r) => {
      const k = normalizeText(r.nome);
      if (!k) return;
      const arr = m.get(k) || [];
      arr.push(r);
      m.set(k, arr);
    });
    return m;
  }, [ruasOsm]);

  // Indexa rua_osm em grid espacial para fallback por proximidade
  const ruaOsmGrid = useMemo(() => {
    const CELL = 0.003; // ~330m
    const grid = new Map<string, RuaOsm[]>();
    for (const r of ruasOsm) {
      if (!r.coords || r.coords.length < 2) continue;
      let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
      for (const [la, lo] of r.coords) {
        if (la < minLat) minLat = la;
        if (la > maxLat) maxLat = la;
        if (lo < minLng) minLng = lo;
        if (lo > maxLng) maxLng = lo;
      }
      const i0 = Math.floor(minLat / CELL), i1 = Math.floor(maxLat / CELL);
      const j0 = Math.floor(minLng / CELL), j1 = Math.floor(maxLng / CELL);
      for (let i = i0; i <= i1; i++) {
        for (let j = j0; j <= j1; j++) {
          const k = `${i}:${j}`;
          const arr = grid.get(k) || [];
          arr.push(r);
          grid.set(k, arr);
        }
      }
    }
    return { grid, CELL };
  }, [ruasOsm]);

  // Escolhe a melhor polyline OSM para uma NAP: prefere o osm_id da faixa,
  // depois ruas com o mesmo nome próximas; por fim cai num fallback espacial
  // que pega a polyline OSM mais próxima do ponto (independente do nome) —
  // evita o segmento horizontal sintético quando o nome da rua no IXC não
  // bate exatamente com o nome do OSM.
  function pickBestOsmLine(n: NapPlot): RuaOsm | null {
    const candidatas: RuaOsm[] = [];
    const seen = new Set<number>();

    const add = (r: RuaOsm | undefined | null) => {
      if (!r) return;
      const id = Number(r.osm_id);
      if (seen.has(id)) return;
      seen.add(id);
      candidatas.push(r);
    };

    if (n.osm_id != null) add(ruaOsmById.get(n.osm_id));

    const nomes = new Set<string>();
    if (n.ruaPrincipal) nomes.add(normalizeText(n.ruaPrincipal));
    (ruasPorNap.get(n.prefixo_nap) || []).forEach((r) => nomes.add(normalizeText(r.rua)));
    nomes.forEach((nome) => (ruaOsmByNome.get(nome) || []).forEach(add));

    let melhor: { rua: RuaOsm; dist: number } | null = null;
    for (const rua of candidatas) {
      if (rua.coords.length < 2) continue;
      const cf = closestFractionOnLine(rua.coords, [n.lat, n.lng]);
      if (!cf) continue;
      if (cf.distanceMeters > 120) continue;
      if (!melhor || cf.distanceMeters < melhor.dist) {
        melhor = { rua, dist: cf.distanceMeters };
      }
    }
    // Se a rua nomeada já está coladinha no ponto, ótimo
    if (melhor && melhor.dist <= 25) return melhor.rua;

    // Fallback espacial: varre as células vizinhas e pega a polyline OSM mais
    // próxima dentro de 90m (cobre geocodificações com erro de meia quadra)
    const { grid, CELL } = ruaOsmGrid;
    const ci = Math.floor(n.lat / CELL);
    const cj = Math.floor(n.lng / CELL);
    let melhorEspacial: { rua: RuaOsm; dist: number } | null = null;
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        const arr = grid.get(`${ci + di}:${cj + dj}`);
        if (!arr) continue;
        for (const rua of arr) {
          if (rua.coords.length < 2) continue;
          const cf = closestFractionOnLine(rua.coords, [n.lat, n.lng]);
          if (!cf) continue;
          if (cf.distanceMeters > 90) continue;
          if (!melhorEspacial || cf.distanceMeters < melhorEspacial.dist) {
            melhorEspacial = { rua, dist: cf.distanceMeters };
          }
        }
      }
    }
    if (melhorEspacial && (!melhor || melhorEspacial.dist < melhor.dist)) {
      return melhorEspacial.rua;
    }
    return melhor?.rua ?? null;
  }



  return (
    <div className="h-screen flex flex-col bg-background">
      {/* Header */}
      <div className="border-b bg-card/95 backdrop-blur z-[1000]">
        <div className="px-4 py-2.5 flex items-center gap-3">
          <MapPin className="h-5 w-5 text-primary shrink-0" />
          <h1 className="text-base md:text-lg font-semibold whitespace-nowrap">
            Mapa de Infraestrutura das NAPs
          </h1>
          <div className="flex-1 max-w-2xl">
            <Input
              placeholder="Pesquisar NAP ou Rua"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              className="h-9"
            />
          </div>
          <div className="flex items-center gap-1.5 ml-auto">
            {ixcStats && (
              <div
                className="hidden md:flex items-center gap-1.5 px-2.5 h-9 rounded-md border bg-card text-[11px] leading-none"
                title="Logins ativos no IXC vinculados a alguma NAP cadastrada"
              >
                <span className="text-muted-foreground uppercase tracking-wide">IXC</span>
                <span className="font-semibold tabular-nums">
                  {ixcStats.comNap.toLocaleString("pt-BR")}
                </span>
                <span className="text-muted-foreground">/</span>
                <span className="font-semibold tabular-nums">
                  {ixcStats.ativos.toLocaleString("pt-BR")}
                </span>
                <span
                  className={
                    ixcStats.ativos > 0 && ixcStats.comNap / ixcStats.ativos >= 0.9
                      ? "text-emerald-500"
                      : ixcStats.comNap / Math.max(ixcStats.ativos, 1) >= 0.7
                      ? "text-amber-500"
                      : "text-destructive"
                  }
                >
                  ({ixcStats.ativos > 0 ? Math.round((ixcStats.comNap / ixcStats.ativos) * 100) : 0}%)
                </span>
              </div>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="shrink-0 gap-1.5 h-9"
              onClick={rodarGeocode}
              disabled={geocodLoading}
              title="Geocodificar próximo lote de 50 NAPs via Nominatim"
            >
              {geocodLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Zap className="h-4 w-4" />
              )}
              <span className="hidden md:inline text-xs">
                {geocodStats.feitos}/{geocodStats.total}
              </span>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="shrink-0 h-9 w-9 lg:hidden"
              onClick={() => setFiltrosAbertos((v) => !v)}
            >
              <Filter className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>


      {/* Map area */}
      <div className="flex-1 relative">
        {loading ? (
          <div className="absolute inset-0 flex items-center justify-center bg-background/60 z-[500]">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : null}

        <MapContainer
          center={[-23.71, -46.55]}
          zoom={13}
          minZoom={10}
          maxZoom={20}
          scrollWheelZoom
          className="h-full w-full"
          style={{ background: "#0b1220" }}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={20}
            maxNativeZoom={19}
          />

          <FitBounds
            bounds={bounds}
            isFiltered={busca.trim().length > 0 || bairroFiltro !== "__all__"}
          />

          {napsRender.map((n) => {
            const cor = corHex[n.status_cor];
            const isLotada = (n.ocupacao_pct ?? 0) >= 100;
            const emAlarme = napAlarmes.has(n.prefixo_nap);
            return (
              <Fragment key={n.prefixo_nap}>
                {/* Halo pulsante para NAPs 100% lotadas — divIcon HTML/CSS, visível em qualquer zoom */}
                {isLotada && (
                  <Marker
                    position={[n.lat, n.lng]}
                    interactive={false}
                    keyboard={false}
                    icon={L.divIcon({
                      className: "nap-lotada-pulse-icon",
                      html: '<span class="nap-lotada-ring"></span><span class="nap-lotada-ring nap-lotada-ring-delay"></span>',
                      iconSize: [0, 0],
                      iconAnchor: [0, 0],
                    })}
                  />
                )}

                {/* Alarme: todos os clientes da NAP caíram simultaneamente */}
                {emAlarme && (
                  <Marker
                    position={[n.lat, n.lng]}
                    interactive={false}
                    keyboard={false}
                    icon={L.divIcon({
                      className: "nap-alarme-pulse-icon",
                      html: [
                        '<span class="nap-alarme-sweep"></span>',
                        '<span class="nap-alarme-ring"></span>',
                        '<span class="nap-alarme-ring nap-alarme-ring-delay"></span>',
                        '<span class="nap-alarme-ring nap-alarme-ring-delay2"></span>',
                        '<span class="nap-alarme-core">⚠</span>',
                        '<span class="nap-alarme-banner">FORA DO AR</span>',
                      ].join(""),
                      iconSize: [0, 0],
                      iconAnchor: [0, 0],
                    })}
                  />
                )}


                {/* Trecho de rua pintado na cor da NAP */}
                {(() => {
                  const rua = pickBestOsmLine(n);

                  // Caminho 1: temos geometria OSM próxima → pintar trecho sobre a rua real
                  if (rua && rua.coords.length >= 2) {
                    const sub = sliceLineAroundPoint(rua.coords, [n.lat, n.lng], NAP_SEGMENT_METERS, 80);
                    if (sub.length >= 2) {
                      return (
                        <Polyline
                          positions={sub as any}
                          pathOptions={{
                            color: cor,
                            weight: 6,
                            opacity: 0.55,
                            lineCap: "round",
                            interactive: false,
                          }}
                        />
                      );
                    }
                  }

                  // Sem geometria OSM confiável: não desenha linha sintética
                  // para evitar trechos horizontais fora da rua.
                  return null;
                })()}
                {/* Marcador da NAP — maior e mais destacado */}
                <CircleMarker
                  center={[n.lat, n.lng]}
                  radius={10}
                  pathOptions={{
                    color: "#ffffff",
                    weight: 3,
                    fillColor: cor,
                    fillOpacity: 0.95,
                    className: n.status_cor === "vermelho" ? "nap-critical-pulse" : undefined,
                  }}
                  eventHandlers={{
                    add: (e) => {
                      (e.target as L.Path).bringToFront?.();
                    },
                    click: () => setSelectedNap(n.prefixo_nap),
                  }}
                >
                  <Tooltip
                    direction="right"
                    offset={[12, 0]}
                    opacity={1}
                    permanent={napsRender.length <= 80}
                    className="!bg-card/95 !text-foreground !border-0 !shadow-md !px-1.5 !py-0.5 !rounded-md !text-[10px] !font-semibold !backdrop-blur"
                  >
                    NAP-{n.prefixo_nap}
                  </Tooltip>
                  {selectedNap === n.prefixo_nap && (
                    <Popup
                      maxWidth={620}
                      minWidth={420}
                      maxHeight={560}
                      autoPan
                      keepInView
                      autoPanPaddingTopLeft={[40, 80]}
                      autoPanPaddingBottomRight={[40, 40]}
                      closeOnClick={false}
                      eventHandlers={{ remove: () => setSelectedNap(null) }}
                    >
                      <div className="text-foreground p-2 min-w-[400px] max-w-[580px] max-h-[520px] overflow-y-auto">
                        <NapDetailContent
                          napNumero={n.prefixo_nap}
                          canEditCapacity={false}
                          userEmail={user?.email ?? null}
                          compact
                          onCapacityUpdated={(napStr, capacidade, pct) => {
                            setResumos((prev) =>
                              prev.map((r) =>
                                r.prefixo_nap === napStr
                                  ? {
                                      ...r,
                                      capacidade,
                                      ocupacao_pct: pct,
                                      status_cor: statusFromOccupation(r.total_ativos ?? 0, capacidade, pct, r.cancelados_ultimo_ano ?? 0),
                                    }
                                  : r,
                              ),
                            );
                          }}
                        />
                      </div>
                    </Popup>

                  )}
                </CircleMarker>
              </Fragment>
            );
          })}

        </MapContainer>

        {/* Sidebar / filtros (overlay esquerda) */}
        <div
          className={`absolute top-3 left-3 z-[500] w-64 transition-transform ${
            filtrosAbertos ? "translate-x-0" : "-translate-x-[110%] lg:translate-x-0"
          }`}
        >
          <Card className="shadow-lg bg-card/85 backdrop-blur border-border/60">
            <CardHeader className="pb-2 flex flex-row items-center justify-between">
              <CardTitle className="text-xs uppercase tracking-wide text-muted-foreground">
                Filtros
              </CardTitle>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 lg:hidden"
                onClick={() => setFiltrosAbertos(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1 block">
                  Bairro
                </label>
                <Select value={bairroFiltro} onValueChange={setBairroFiltro}>
                  <SelectTrigger className="h-9">
                    <SelectValue placeholder="Todos" />
                  </SelectTrigger>
                  <SelectContent className="max-h-[300px] z-[1100]">
                    <SelectItem value="__all__">Todos os bairros</SelectItem>
                    {bairrosDistintos.map((b) => (
                      <SelectItem key={b} value={b}>
                        {b}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {(bairroFiltro !== "__all__" || busca) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full h-8"
                  onClick={() => {
                    setBairroFiltro("__all__");
                    setBusca("");
                  }}
                >
                  Limpar filtros
                </Button>
              )}

              <div className="border-t pt-3 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">No mapa</span>
                  <span className="font-medium">
                    {napsFiltrados.length} / {napsPlot.length}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" />
                    Saudáveis
                  </span>
                  <span className="font-medium">{totais.verde}</span>
                </div>
                <div className="flex justify-between">
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-full bg-amber-500" />
                    Atenção
                  </span>
                  <span className="font-medium">{totais.amarelo}</span>
                </div>
                <div className="flex justify-between">
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-full bg-red-500" />
                    Críticas
                  </span>
                  <span className="font-medium">{totais.vermelho}</span>
                </div>
                <div className="flex justify-between">
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: "#a855f7" }} />
                    Sem logins
                  </span>
                  <span className="font-medium">{totais.roxo}</span>
                </div>
                <div className="flex justify-between">
                  <span className="flex items-center gap-1.5">
                    <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: "#3b82f6" }} />
                    Ativa sem clientes
                  </span>
                  <span className="font-medium">{totais.azul}</span>
                </div>
                <div className="text-[10px] text-muted-foreground pt-2 border-t mt-2">
                  {napsSemGeo > 0 && (
                    <>
                      {napsSemGeo} NAP(s) sem geolocalização não exibidas.
                    </>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Legenda (overlay direita) */}
        <div className="absolute top-3 right-3 z-[500]">
          <Card className="shadow-lg bg-card/85 backdrop-blur border-border/60">
            <CardContent className="p-2.5 space-y-1.5 text-[11px]">
              <div className="font-semibold text-[10px] uppercase tracking-wide text-muted-foreground mb-1">
                Legenda
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-block h-3 w-3 rounded-full bg-emerald-500 ring-2 ring-background" />
                <span>Saudável (até ~65% de ocupação)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-block h-3 w-3 rounded-full bg-amber-500 ring-2 ring-background" />
                <span>Atenção (~65% a ~86%)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-block h-3 w-3 rounded-full bg-red-500 ring-2 ring-background" />
                <span>Crítico (acima de ~86%)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-block h-3 w-3 rounded-full ring-2 ring-background" style={{ backgroundColor: "#a855f7" }} />
                <span>Sem logins associados</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-block h-3 w-3 rounded-full ring-2 ring-background" style={{ backgroundColor: "#3b82f6" }} />
                <span>Ativa sem clientes (com cancelados)</span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

    </div>
  );
}
