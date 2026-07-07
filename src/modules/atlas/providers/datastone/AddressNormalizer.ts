// AddressNormalizer — helpers para transformar campos brutos em chaves
// estáveis de endereço. AGORA reexporta de src/shared/atlas/address-normalizer
// (fonte única). O objeto legado é mantido para não quebrar chamadas antigas.
import {
  normStr,
  normCep,
  normNumero,
  normComplemento,
  addressKey,
} from "@/shared/atlas/address-normalizer";

export {
  normStr,
  normCep,
  normNumero,
  normComplemento,
  addressKey,
  stripAccents,
  stripStreetType,
  deduplicateByAddressKey,
} from "@/shared/atlas/address-normalizer";

export const AddressNormalizer = {
  str: normStr,
  cep: normCep,
  numero: normNumero,
  complemento: normComplemento,
  key: (a: { cep?: string; logradouro?: string; numero?: string; complemento?: string }) => addressKey(a),
};
