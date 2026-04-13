import { useQuery } from "@tanstack/react-query";
import devlem1 from "@/services/devlem1";

export interface IxcCliente {
  id: string;
  razao: string;
  nome_fantasia?: string | null;
  tipo_pessoa?: string | null;
  cpf_cnpj?: string | null;
  fone?: string | null;
  celular?: string | null;
  email?: string | null;
  cidade?: string | null;
  endereco?: string | null;
  bairro?: string | null;
  cep?: string | null;
  uf?: string | null;
  data_cadastro?: string | null;
}

export function useClientesDoDia(date: string) {
  return useQuery({
    queryKey: ["ixc_clientes_dia", date],
    queryFn: async () => {
      // Buscar clientes cadastrados na data específica
      // Usa grid_param para filtrar por data_cadastro no IXC
      const gridParam = JSON.stringify([
        { TB: "cliente.data_cadastro", OP: ">=", P: `${date} 00:00:00` },
        { TB: "cliente.data_cadastro", OP: "<=", P: `${date} 23:59:59` },
      ]);

      const { registros } = await devlem1.clientes({
        rp: 1000,
        sortname: "id",
        sortorder: "desc",
        grid_param: gridParam,
      });

      console.log("[Comercial] clientes do dia", date, ":", registros?.length ?? 0);
      return (registros ?? []) as unknown as IxcCliente[];
    },
  });
}
