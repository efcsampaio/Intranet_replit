export type NapKmzParsed = {
  nomeKmz: string;
  tipo: 'CA' | 'ARG' | 'DG';
  prefixo: string;
  nomeExibido: string;
};

export function parseNomeKmz(nomeRaw: string): NapKmzParsed | null {
  const nome = nomeRaw.trim().toUpperCase();

  const matchCA = nome.match(/^CA[_\s-]?(\d+)$/);
  if (matchCA) {
    return { nomeKmz: nomeRaw, tipo: 'CA', prefixo: matchCA[1], nomeExibido: `NAP ${matchCA[1]}` };
  }

  const matchARG = nome.match(/^ARG[_\s-]?(\d+)$/);
  if (matchARG) {
    return { nomeKmz: nomeRaw, tipo: 'ARG', prefixo: matchARG[1], nomeExibido: `NAP ARG_${matchARG[1]}` };
  }

  const matchDG = nome.match(/^DG[_\s-]?(\d+)$/);
  if (matchDG) {
    return { nomeKmz: nomeRaw, tipo: 'DG', prefixo: matchDG[1], nomeExibido: `NAP DG_${matchDG[1]}` };
  }

  return null;
}
