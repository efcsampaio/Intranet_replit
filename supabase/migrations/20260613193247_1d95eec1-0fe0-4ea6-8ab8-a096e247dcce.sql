-- Restrict sensitive PII columns in contratos_renovacao from broad authenticated access.
-- CPF/CNPJ, endereço completo, bairro and cidade are not used by any client UI.
-- Edge functions use service_role and remain unaffected.
REVOKE SELECT (cliente_cpf_cnpj, cliente_endereco, cliente_bairro, cliente_cidade)
  ON public.contratos_renovacao FROM authenticated;
REVOKE SELECT (cliente_cpf_cnpj, cliente_endereco, cliente_bairro, cliente_cidade)
  ON public.contratos_renovacao FROM anon;