# Mapa NAP com geometria real das ruas (OSM)

Hoje o `/dev/mapa-leve` desenha um segmento sintético em cima da NAP, dividido proporcionalmente entre as NAPs da mesma rua. Vamos trocar isso pela curva real da rua vinda do OpenStreetMap, fatiando a polyline em pedaços por NAP.

## Passos

### 1. Tabela `rua_osm` (jsonb, sem PostGIS)
```sql
CREATE TABLE public.rua_osm (
  osm_id     BIGINT PRIMARY KEY,
  nome       TEXT NOT NULL,
  nome_norm  TEXT NOT NULL,         -- minúsculo, sem acento, sem "Rua/Av"
  bairro     TEXT,
  coords     jsonb NOT NULL,         -- [[lat,lng], ...]
  criado_em  TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX ON public.rua_osm (nome_norm);
```
RLS: leitura `authenticated`, escrita só admin (igual `nap_faixa_numeracao`).

Adicionar `osm_id BIGINT` em `nap_faixa_numeracao` + índice.

### 2. Edge function `sync-ruas-osm`
- Lista `DISTINCT rua, bairro` de `nap_faixa_numeracao WHERE osm_id IS NULL`.
- Para cada rua, consulta Overpass API limitada a um bbox da região (SBC/ABC). Query:
  ```
  [out:json][timeout:25];
  way["highway"]["name"~"^<rua>$",i](bbox);
  out geom;
  ```
- Pega o primeiro `way` com match (e bairro se possível); extrai `id` + `geometry[]`.
- Upsert em `rua_osm` (coords como `[[lat,lon],...]`).
- Em seguida, faz UPDATE em `nap_faixa_numeracao` ligando `osm_id` pelo `nome_norm` (+ bairro quando bate).
- Throttle entre chamadas (Overpass pede ~1 req/s).
- Body opcional `{ rua, bairro }` para sincronizar uma só.

### 3. Front `/dev/mapa-leve`
- Novo state `ruas: RuaOsm[]`. Carrega `rua_osm` filtrando pelos `osm_id` presentes nas faixas das NAPs visíveis.
- Renderização:
  1. Para cada rua: `<Polyline>` base cinza (`#cbd5e1`, weight 3, opacity 0.6).
  2. Para cada NAP que tem `osm_id` + `numero_ini/fim`:
     - Calcula `minNumero`/`maxNumero` do grupo de NAPs da mesma rua.
     - `iniFrac = (numero_ini - min) / (max - min)`, idem `fimFrac`.
     - `sliceLineByFraction(coords, iniFrac, fimFrac)` retorna o subtrecho.
     - `<Polyline>` colorida (`corHex[status_cor]`, weight 6, opacity 0.9, `lineCap: round`).
  3. Fallback (sem `osm_id`): mantém o segmento sintético atual.
- Helpers em `src/lib/geo.ts`: `haversine`, `interpolate`, `computeTotalLength`, `sliceLineByFraction`.

### 4. Trigger de sync
- Botão "Sincronizar ruas OSM" no `/dev/monitor-nap` que invoca `sync-ruas-osm` (full ou por rua).
- Não vou colocar cron — roda manual por enquanto.

## Ordem de entrega
1. Migration: `rua_osm` + `osm_id` em `nap_faixa_numeracao` (pede aprovação).
2. Edge `sync-ruas-osm` + botão no Monitor de NAP.
3. Front: helpers `geo.ts` + ajuste no `DevMapaLeve.tsx` (Polylines OSM + fallback).

## Pontos de decisão
- **Bbox da Overpass**: vou usar bbox do ABC paulista (~−24.0,−46.7,−23.5,−46.4). Se as NAPs forem de outra região, me avisa.
- **Match de rua**: normalização básica (lower + remove acento + remove prefixo "Rua/Av/Avenida/Travessa/Rod"). Se Overpass devolver vários `ways` com mesmo nome (rua longa fatiada), pego o mais próximo do `lat/lng` da NAP.
- **Sem PostGIS** — coords em jsonb. Fatiamento feito no front. Funciona bem até alguns milhares de ruas.

Confirma que posso seguir? Se sim, começo pela migration.