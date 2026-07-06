// Atlas — feature flags globais. Fonte única para o cleanup do Atlas Native.
// Prioridade: localStorage (dev override) > env > default.
export interface AtlasFlags {
  /** Cobertura oficial da K2 é a fonte primária de oportunidades. */
  atlas_native_coverage_enabled: boolean;
}

const DEFAULTS: AtlasFlags = {
  atlas_native_coverage_enabled: true,
};

const LS_PREFIX = "atlas.flag.";

function readLs(key: keyof AtlasFlags): boolean | null {
  if (typeof window === "undefined") return null;
  const v = window.localStorage.getItem(LS_PREFIX + key);
  if (v === "true") return true;
  if (v === "false") return false;
  return null;
}

export function getFlag<K extends keyof AtlasFlags>(key: K): AtlasFlags[K] {
  const ls = readLs(key);
  if (ls !== null) return ls as AtlasFlags[K];
  return DEFAULTS[key];
}

export function setFlag<K extends keyof AtlasFlags>(key: K, value: AtlasFlags[K]): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(LS_PREFIX + key, String(value));
  window.dispatchEvent(new CustomEvent("atlas:flagChanged", { detail: { key, value } }));
}

export const isNativeCoverageEnabled = () => getFlag("atlas_native_coverage_enabled");
