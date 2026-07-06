// AddressNormalizer — helpers para transformar campos brutos em chaves
// estáveis de endereço. Usado no cliente para comparações locais
// (a normalização "oficial" acontece no backend).

function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export const AddressNormalizer = {
  str(s: unknown): string {
    return stripAccents(String(s ?? "").trim().toUpperCase()).replace(/\s+/g, " ");
  },
  cep(s: unknown): string {
    return String(s ?? "").replace(/\D+/g, "").padStart(8, "0").slice(-8);
  },
  numero(s: unknown): string {
    const raw = String(s ?? "").trim().toUpperCase();
    if (!raw || raw === "SN" || raw === "S/N") return "SN";
    return raw.replace(/\s+/g, "");
  },
  complemento(s: unknown): string {
    return this.str(s).replace(/[.,;]/g, "");
  },
  key(a: { cep?: string; logradouro?: string; numero?: string; complemento?: string }): string {
    return [
      this.cep(a.cep),
      this.str(a.logradouro),
      this.numero(a.numero),
      this.complemento(a.complemento),
    ].join("|");
  },
};
