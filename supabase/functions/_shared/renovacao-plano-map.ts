// Mapeamento de plano de renovação (upgrade) por plano_nome + filial.
//
// Regras oficiais (K2 Network — atualizado 10/07/2026):
//
//   100 MEGAS / 100 MEGAS PLUS     → 200 MEGAS
//                                    filial 9/11 → id 150, demais → id 143
//   40 MEGAS (nome engana, real 100Mb) → 200 MEGAS
//                                    filial 9/11 → id 150, demais → id 143
//                                    template mostra "de 100Mb para 200Mb"
//   90 MEGAS ARGO (nome engana, real 100Mb) → 200 MEGAS
//                                    filial 9/11 → id 150, demais → id 143
//                                    template mostra "de 100Mb para 200Mb"
//   200 MEGAS / 200 MEGAS PLUS     → 300 MEGAS (id 98) — piloto histórico
//   300 MEGAS                      → 400 MEGAS
//                                    filial 9/11 → id 151, demais → id 144
//   400 MEGAS / 400 MEGAS PLUS     → 500 MEGAS
//                                    filial 9/11 → id 155, demais → id 122
//
// Antes deste mapa, TODOS os contratos preparados iam para id 98 (default do
// env var RENOVACAO_PLANO_NOVO_ID), o que rebaixou clientes de 400MB para
// 300MB. Bug identificado em 08/07/2026.
//
// Também expõe extractMegaAtual / mapVelocidadeNova para renderizar as
// variáveis {{2}} e {{3}} do template `renovacao_presente_mega_v1`.

export type FilialId = string | number | null | undefined;

const NORMALIZED = (s: string) => (s ?? "").toUpperCase().trim();

export interface PlanoAlvo {
  plano_novo_id: string;
  velocidade_atual_mb: string;
  velocidade_nova_mb: string;
  motivo: string;
}

/** Extrai o número de mega do plano_nome ("400 MEGAS PLUS" -> "400"). */
export function extractMegaAtual(planoNome: string | null | undefined): string | null {
  if (!planoNome) return null;
  const m = String(planoNome).match(/(\d{2,4})\s*MEGA/i);
  return m ? m[1] : null;
}

const isFilial9ou11 = (f: string) => f === "9" || f === "11";

/**
 * Deriva o alvo do upgrade dado o plano atual e a filial do contrato.
 * Devolve null quando o par plano/filial não está mapeado — o caller
 * DEVE tratar isso como bloqueio (nunca cair no default "98" às cegas).
 */
export function resolvePlanoAlvo(
  planoNome: string | null | undefined,
  idFilial: FilialId,
): PlanoAlvo | null {
  const nome = NORMALIZED(planoNome ?? "");
  const filial = String(idFilial ?? "").trim();
  const mega = extractMegaAtual(nome);
  const f911 = isFilial9ou11(filial);

  // Override: nomes que mentem — planos vendidos como 40/90 mas entregam 100Mb.
  // Devem seguir o mesmo alvo (200Mb) e template do 100 MEGAS.
  //   "40 MEGAS"      (real 100Mb)
  //   "90 MEGAS ARGO" (real 100Mb)
  const nomeReal100 =
    /(^|\b)40\s*MEGA/i.test(nome) || /(^|\b)90\s*MEGA.*ARGO/i.test(nome);

  if (nomeReal100) {
    return {
      plano_novo_id: f911 ? "150" : "143",
      velocidade_atual_mb: "100",
      velocidade_nova_mb: "200",
      motivo: `nome=${nome} (real 100MB) → 200MB (filial ${filial || "?"} → id ${f911 ? "150" : "143"})`,
    };
  }

  // 100 MEGAS / 100 MEGAS PLUS → 200 MEGAS
  if (mega === "100") {
    return {
      plano_novo_id: f911 ? "150" : "143",
      velocidade_atual_mb: "100",
      velocidade_nova_mb: "200",
      motivo: `100MB → 200MB (filial ${filial || "?"} → id ${f911 ? "150" : "143"})`,
    };
  }

  // 200 MEGAS / 200 MEGAS PLUS → 300 MEGAS (id 98)
  if (mega === "200") {
    return {
      plano_novo_id: "98",
      velocidade_atual_mb: "200",
      velocidade_nova_mb: "300",
      motivo: "200MB → 300MB (piloto histórico)",
    };
  }

  // 300 MEGAS → 400 MEGAS
  if (mega === "300") {
    return {
      plano_novo_id: f911 ? "151" : "144",
      velocidade_atual_mb: "300",
      velocidade_nova_mb: "400",
      motivo: `300MB → 400MB (filial ${filial || "?"} → id ${f911 ? "151" : "144"})`,
    };
  }

  // 400 MEGAS / 400 MEGAS PLUS → 500 MEGAS
  if (mega === "400") {
    return {
      plano_novo_id: f911 ? "155" : "122",
      velocidade_atual_mb: "400",
      velocidade_nova_mb: "500",
      motivo: `400MB → 500MB (filial ${filial || "?"} → id ${f911 ? "155" : "122"})`,
    };
  }

  return null;
}
