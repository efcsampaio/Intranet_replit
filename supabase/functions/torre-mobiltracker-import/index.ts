// Importa lista de veículos/técnicos para torre_veiculos_mapeamento
// Casa por IMEI com o endpoint /trackers da Mobiltracker para descobrir o trackerId real.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const MOBILTRACKER_BASE = "https://api.mobiltracker.com.br";
const MT_KEY = Deno.env.get("MOBILTRACKER_API_KEY")!;
const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

type Seed = {
  imei: string;        // normalizado, só dígitos
  placa: string | null;
  modelo: string | null;
  nome_tecnico: string;
  telefone: string | null;
};

// Lista fornecida pelo cliente. Formato cru: "<rotulo>", "<IMEI>", "<telefone>"
const SEED_RAW: Array<[string, string, string]> = [
  ["RASTREADOR 11988391518", "86-489303-627603-1", "(11) 98839-1518"],
  ["RASTREADOR 11945819428", "86-816605-628274-2", "(11) 94581-9428"],
  ["RASTREADOR 11988392307", "86-489303-628391-2", "(11) 98839-2307"],
  ["CMW-6A68 - MOBI - SERGIO MEIRELES", "86-489303-213199-0", "(11) 94574-1213"],
  ["RASTREADOR 11978258310", "86-816605-518852-8", "(11) 97825-8310"],
  ["RNP-8I34 - MOBI - THIAGO SILVA", "86-816605-519185-2", "(11) 97824-7228"],
  ["EUB-2261 - MOBI - MAICON MUNIZ", "86-489303-289506-5", "(11) 94580-0074"],
  ["GCK-5782 - KWID - THIAGO GOMES", "86-489303-212925-9", "(11) 94577-4311"],
  ["BIS-3658 - KWID - GUILHERME FERNANDES", "86-489303-213101-6", "(11) 94576-5395"],
  ["RVS-6I23 - MOBI - JOSE MATEUS", "86-489303-212771-7", "(11) 94570-5478"],
  ["FWT-0G63 - MOBI - JOSE MANOEL", "86-489303-212897-0", "(11) 94565-0838"],
  ["SYH-7J27 - MOBI - JOEL", "86-489303-213168-5", "(11) 94566-6125"],
  ["RND-1A31 - MOBI - GUSTAVO DIAS", "86-489303-213132-1", "(11) 94561-7194"],
  ["RVU-3E97 - MOBI - JOSE ALEXANDRE", "86-489303-213131-3", "(11) 94571-7796"],
  ["RNM-8C27 - MOBI - VALTER GUILHERME", "86-816605-519169-6", "(11) 97826-8810"],
  ["PXZ-2774 - MONTANA - MANUTENÇÃO", "86-384405-089526-4", "(11) 97856-9213"],
  ["FUC-6738 - UNO - GIOVANI DE ARAÚJO", "86-384405-094300-7", "(11) 97850-8500"],
  ["AZI-5359 - UNO - CALIXTO", "86-384405-094302-3", "(11) 97850-8530"],
  ["AZI-5361 - UNO - WANDERSON FELIPE", "86-384405-094272-8", "(11) 97850-8615"],
  ["GCN-0849 - FIORINO - GILBERTO RAMOS", "86-384405-094216-5", "(11) 97849-7806"],
  ["GDD-4A29 - MOBI - DEIVID", "86-384405-094275-1", "(11) 97854-3363"],
  ["RMO-3F83 - MOBI - RAFAEL FAGUNDES", "86-384405-094223-1", "(11) 97850-8676"],
  ["PXV-9E32 UNO - ALISSON FELIPE", "86-489303-919132-8", "(11) 97849-7969"],
  ["RMK-8G87 - MOBI - WELLINGTON BELCHIOR", "86-384405-094220-7", "(11) 97850-8563"],
  ["FVX-7382- UNO - RENAN APARECIDO", "86-489503-222535-9", "(11) 97862-6108"],
  ["GBV-0J91- UNO - GARDIEL FERREIRA", "86-384405-089505-8", "(11) 97858-3503"],
  ["DKY-0J95 - GOL - JEAN DO LIVRAMENTO", "86-384405-089582-7", "(11) 97860-2371"],
  ["SHE-7A99 - MOBI - PAULO HENRIQUE", "86-384405-094214-0", "(11) 97850-8659"],
];

function parseSeedRow(rotulo: string, imeiRaw: string, telRaw: string): Seed {
  const imei = imeiRaw.replace(/\D/g, "");
  const telefone = telRaw.replace(/\D/g, "") || null;
  if (/^RASTREADOR\s/i.test(rotulo)) {
    return { imei, placa: null, modelo: null, nome_tecnico: rotulo.trim(), telefone };
  }
  // Placa Mercosul/antiga: AAA-NNNN ou AAA-NANN (4 chars alfanum após hífen)
  const placaMatch = rotulo.match(/^\s*([A-Z]{3}-?[0-9][A-Z0-9][0-9]{2})\s*[- ]\s*(.*)$/i);
  if (placaMatch) {
    const placa = placaMatch[1].toUpperCase().replace(/^([A-Z]{3})([0-9])/, "$1-$2");
    const resto = placaMatch[2].trim();
    // resto = "MODELO - NOME" (ou só NOME)
    const idx = resto.indexOf(" - ");
    if (idx >= 0) {
      return {
        imei,
        placa,
        modelo: resto.slice(0, idx).trim() || null,
        nome_tecnico: resto.slice(idx + 3).trim(),
        telefone,
      };
    }
    // sem hífen: tenta separar primeira palavra como modelo
    const sp = resto.split(/\s+/);
    if (sp.length >= 2) {
      return {
        imei,
        placa,
        modelo: sp[0],
        nome_tecnico: sp.slice(1).join(" "),
        telefone,
      };
    }
    return { imei, placa, modelo: null, nome_tecnico: resto, telefone };
  }
  return { imei, placa: null, modelo: null, nome_tecnico: rotulo.trim(), telefone };
}

function pickField(obj: any, keys: string[]): string | null {
  for (const k of keys) {
    if (obj?.[k] != null) return String(obj[k]);
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supa = createClient(SUPABASE_URL, SERVICE_ROLE);

  try {
    const seeds = SEED_RAW.map(([r, i, t]) => parseSeedRow(r, i, t));

    // Busca lista de trackers da Mobiltracker — tenta endpoint padrão
    let trackers: any[] = [];
    let trackersEndpointUsed = "/trackers";
    try {
      const r = await fetch(`${MOBILTRACKER_BASE}/trackers`, {
        headers: { Authorization: `AuthDevice ${MT_KEY}` },
      });
      if (r.ok) {
        const j = await r.json();
        trackers = Array.isArray(j) ? j : (j?.trackers ?? j?.data ?? []);
      } else {
        trackersEndpointUsed += ` (HTTP ${r.status})`;
      }
    } catch (e) {
      trackersEndpointUsed += ` (erro: ${(e as Error).message})`;
    }

    // Indexa trackers por IMEI (normalizado, só dígitos)
    const byImei = new Map<string, any>();
    for (const t of trackers) {
      const imeiCandidate = pickField(t, ["imei", "IMEI", "Imei", "deviceImei", "device_imei"]);
      if (imeiCandidate) byImei.set(imeiCandidate.replace(/\D/g, ""), t);
    }

    const inseridos: any[] = [];
    const naoCasados: any[] = [];

    for (const seed of seeds) {
      const tracker = byImei.get(seed.imei);
      if (!tracker) {
        naoCasados.push({
          imei: seed.imei,
          placa: seed.placa,
          nome_tecnico: seed.nome_tecnico,
        });
        continue;
      }
      const trackerId = String(
        pickField(tracker, ["trackerId", "id", "trackerID", "tracker_id"]) ?? "",
      );
      if (!trackerId) {
        naoCasados.push({
          imei: seed.imei,
          motivo: "trackerId ausente no payload",
          payload: tracker,
        });
        continue;
      }

      const { error } = await supa
        .from("torre_veiculos_mapeamento")
        .upsert(
          {
            vehicle_id: trackerId,
            placa: seed.placa,
            nome_tecnico: seed.nome_tecnico,
            ativo: true,
            observacoes: [
              seed.modelo ? `Modelo: ${seed.modelo}` : null,
              seed.telefone ? `Chip: ${seed.telefone}` : null,
              `IMEI: ${seed.imei}`,
            ]
              .filter(Boolean)
              .join(" | "),
          },
          { onConflict: "vehicle_id" },
        );

      if (error) {
        naoCasados.push({ imei: seed.imei, erro: error.message });
      } else {
        inseridos.push({ trackerId, placa: seed.placa, nome: seed.nome_tecnico });
      }
    }

    return new Response(
      JSON.stringify(
        {
          ok: true,
          trackersEndpointUsed,
          totalTrackersDaApi: trackers.length,
          seedsTotal: seeds.length,
          inseridos: inseridos.length,
          naoCasados: naoCasados.length,
          detalheInseridos: inseridos,
          detalheNaoCasados: naoCasados,
          // amostra do primeiro tracker da API pra inspecionar campos disponíveis
          amostraTracker: trackers[0] ?? null,
        },
        null,
        2,
      ),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(
      JSON.stringify({ ok: false, erro: (e as Error).message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
