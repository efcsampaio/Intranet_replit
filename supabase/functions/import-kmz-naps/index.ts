// @ts-nocheck
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import JSZip from "npm:jszip@3.10.1";
import { XMLParser } from "npm:fast-xml-parser@4.3.4";

function parseNomeKmz(nomeRaw: string) {
  const nome = String(nomeRaw || "").trim().toUpperCase();
  // CA com sufixo alfabético opcional (CA_037B, CA_378-B)
  let m = nome.match(/^CA[_\s-]?(\d+)[-_\s]?([A-Z]*)$/);
  if (m) {
    const num = String(parseInt(m[1], 10));
    const suf = (m[2] || "").toLowerCase();
    const key = suf ? `CA_${num}${suf}` : `CA_${num}`;
    const display = suf ? `NAP ${num}${suf}` : `NAP ${num}`;
    const prefixo = suf ? `${num}${suf}` : num;
    return { nomeKmz: key, tipo: "CA", prefixoNap: prefixo, nomeExibido: display };
  }
  m = nome.match(/^ARG[_\s-]?(\d+)([A-Z]*)$/);
  if (m) {
    const suf = (m[2] || "").toLowerCase();
    const key = `ARG_${m[1]}${suf}`;
    return { nomeKmz: key, tipo: "ARG", prefixoNap: key, nomeExibido: `NAP ${key}` };
  }
  // DGV/DGA vêm antes de DG (mais específico)
  m = nome.match(/^DGV[_\s-]?(\d+)([A-Z]*)$/);
  if (m) {
    const suf = (m[2] || "").toLowerCase();
    const key = `DGV_${m[1]}${suf}`;
    return { nomeKmz: key, tipo: "DGV", prefixoNap: key, nomeExibido: `NAP ${key}` };
  }
  m = nome.match(/^DGA[_\s-]?(\d+)([A-Z]*)$/);
  if (m) {
    const suf = (m[2] || "").toLowerCase();
    const key = `DGA_${m[1]}${suf}`;
    return { nomeKmz: key, tipo: "DGA", prefixoNap: key, nomeExibido: `NAP ${key}` };
  }
  m = nome.match(/^DG[_\s-]?(\d+)([A-Z]*)$/);
  if (m) {
    const suf = (m[2] || "").toLowerCase();
    const key = `DG_${m[1]}${suf}`;
    return { nomeKmz: key, tipo: "DG", prefixoNap: key, nomeExibido: `NAP ${key}` };
  }
  // CTO_NNNN com sufixo alfabético opcional (CTO_0201A -> CTO_0201a)
  m = nome.match(/^CTO[_\s-]?(\d+)([A-Z]*)$/);
  if (m) {
    const digits = m[1].padStart(4, "0");
    const suf = (m[2] || "").toLowerCase();
    const key = `CTO_${digits}${suf}`;
    return { nomeKmz: key, tipo: "CTO", prefixoNap: key, nomeExibido: `NAP ${key}` };
  }
  return null;
}

function collectPlacemarks(node: any, out: any[]) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const it of node) collectPlacemarks(it, out);
    return;
  }
  if (node.Placemark) {
    const pms = Array.isArray(node.Placemark) ? node.Placemark : [node.Placemark];
    for (const pm of pms) out.push(pm);
  }
  for (const k of Object.keys(node)) {
    if (k === "Placemark") continue;
    const v = node[k];
    if (v && typeof v === "object") collectPlacemarks(v, out);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    const { url } = await req.json();
    if (!url || typeof url !== "string") {
      return new Response(JSON.stringify({ error: "Parâmetro 'url' obrigatório" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Download falhou: ${resp.status}`);
    const buf = new Uint8Array(await resp.arrayBuffer());

    // Detecta se é ZIP (KMZ) ou XML cru (KML). ZIP começa com "PK" (0x50 0x4B).
    let kmlText = "";
    const isZip = buf.length > 1 && buf[0] === 0x50 && buf[1] === 0x4b;
    if (isZip) {
      const zip = await JSZip.loadAsync(buf);
      for (const fname of Object.keys(zip.files)) {
        if (fname.toLowerCase().endsWith(".kml")) {
          kmlText = await zip.files[fname].async("string");
          break;
        }
      }
      if (!kmlText) throw new Error("Nenhum .kml encontrado dentro do KMZ");
    } else {
      kmlText = new TextDecoder("utf-8").decode(buf);
      if (!kmlText.includes("<kml") && !kmlText.includes("<Placemark")) {
        throw new Error("Arquivo não é KMZ nem KML válido");
      }
    }

    const parser = new XMLParser({ ignoreAttributes: false, parseTagValue: false, trimValues: true });
    const xml = parser.parse(kmlText);

    const placemarks: any[] = [];
    collectPlacemarks(xml, placemarks);

    const upsertsByNome = new Map<string, any>();
    let ignorados = 0;
    let semPonto = 0;
    let duplicados = 0;

    for (const pm of placemarks) {
      const name = pm?.name;
      if (!name || !pm?.Point?.coordinates) {
        semPonto++;
        continue;
      }
      const parsed = parseNomeKmz(String(name));
      if (!parsed) {
        ignorados++;
        continue;
      }
      const coordsString = String(pm.Point.coordinates).trim();
      const parts = coordsString.split(",").map((s: string) => parseFloat(s.trim()));
      if (parts.length < 2 || !isFinite(parts[0]) || !isFinite(parts[1])) {
        ignorados++;
        continue;
      }
      const lng = parts[0];
      const lat = parts[1];
      const row = {
        nome_kmz: parsed.nomeKmz,
        tipo: parsed.tipo,
        prefixo: parsed.prefixoNap,
        prefixo_nap: parsed.prefixoNap,
        nome_exibido: parsed.nomeExibido,
        lat,
        lng,
        raw_coords: coordsString,
      };
      if (upsertsByNome.has(row.nome_kmz)) duplicados++;
      upsertsByNome.set(row.nome_kmz, row);
    }

    const upserts = Array.from(upsertsByNome.values());

    // Upsert em lotes
    let upserted = 0;
    const CHUNK = 500;
    for (let i = 0; i < upserts.length; i += CHUNK) {
      const slice = upserts.slice(i, i + CHUNK);
      const { error } = await supabase.from("nap_kmz").upsert(slice, { onConflict: "nome_kmz" });
      if (error) throw new Error(`Erro upsert nap_kmz: ${error.message}`);
      upserted += slice.length;
    }

    // Atualizar naps em uma única operação no banco, evitando timeout na função.
    const { data: applyResult, error: applyError } = await supabase.rpc("apply_nap_kmz_to_naps");
    if (applyError) throw new Error(`Erro atualizando NAPs: ${applyError.message}`);
    const resultRow = Array.isArray(applyResult) ? applyResult[0] : applyResult;
    const napsInseridas = resultRow?.naps_inseridas ?? 0;
    const napsAtualizadas = resultRow?.naps_atualizadas ?? 0;

    return new Response(
      JSON.stringify({
        ok: true,
        placemarks_total: placemarks.length,
        importados: upserts.length,
        duplicados,
        ignorados,
        sem_ponto: semPonto,
        upserted_nap_kmz: upserted,
        naps_inseridas: napsInseridas,
        naps_atualizadas: napsAtualizadas,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e?.message ?? String(e) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
