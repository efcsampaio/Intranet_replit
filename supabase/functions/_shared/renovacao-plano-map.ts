// Mapeamento de plano de renovação (upgrade +100 Mega) por plano_nome + filial.
//
// Regras oficiais (K2 Network — 08/07/2026):
//   200 MEGAS / 200 MEGAS PLUS → plano id 98  (300 MEGAS) — piloto histórico
//   400 MEGAS / 400 MEGAS PLUS → filial 9 ou 11: id 155 (500 MEGAS)
//                                demais filiais: id 122 (500 MEGAS)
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

  // 200 MEGAS / 200 MEGAS PLUS → 300 MEGAS (id 98)
  if (mega === "200") {
    return {
      plano_novo_id: "98",
      velocidade_atual_mb: "200",
      velocidade_nova_mb: "300",
      motivo: "200MB → 300MB (piloto histórico)",
    };
  }

  // 400 MEGAS / 400 MEGAS PLUS → 500 MEGAS
  //   filiais 9 e 11 → id 155
  //   demais         → id 122
  if (mega === "400") {
    const isFilial9ou11 = filial === "9" || filial === "11";
    return {
      plano_novo_id: isFilial9ou11 ? "155" : "122",
      velocidade_atual_mb: "400",
      velocidade_nova_mb: "500",
      motivo: `400MB → 500MB (filial ${filial || "?"} → id ${isFilial9ou11 ? "155" : "122"})`,
    };
  }

  return null;
}
