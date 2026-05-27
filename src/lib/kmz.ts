export type NapKmzParsed = {
  nomeKmz: string;
  tipo: 'CA' | 'ARG' | 'DG' | 'CTO';
  prefixoNap: string; // chave usada em public.naps.prefixo_nap
  nomeExibido: string;
};
  prefixoNap: string; // chave usada em public.naps.prefixo_nap
  nomeExibido: string;
};

export function parseNomeKmz(nomeRaw: string): NapKmzParsed | null {
  const nome = nomeRaw.trim().toUpperCase();

  const matchCA = nome.match(/^CA[_\s-]?(\d+)$/);
  if (matchCA) {
    const num = String(parseInt(matchCA[1], 10));
    return {
      nomeKmz: `CA_${num}`,
      tipo: 'CA',
      prefixoNap: num,
      nomeExibido: `NAP ${num}`,
    };
  }

  const matchARG = nome.match(/^ARG[_\s-]?(\d+)$/);
  if (matchARG) {
    return {
      nomeKmz: `ARG_${matchARG[1]}`,
      tipo: 'ARG',
      prefixoNap: `ARG_${matchARG[1]}`,
      nomeExibido: `NAP ARG_${matchARG[1]}`,
    };
  }

  const matchDG = nome.match(/^DG[_\s-]?(\d+)$/);
  if (matchDG) {
    return {
      nomeKmz: `DG_${matchDG[1]}`,
      tipo: 'DG',
      prefixoNap: `DG_${matchDG[1]}`,
      nomeExibido: `NAP DG_${matchDG[1]}`,
    };
  }

  return null;
}
