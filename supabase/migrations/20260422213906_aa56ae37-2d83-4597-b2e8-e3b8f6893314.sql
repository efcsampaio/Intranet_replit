-- Tabela de permissões por perfil (role)
CREATE TABLE public.role_permissions (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  role app_role NOT NULL UNIQUE,
  sidebar_items TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  dashboard_cards TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;

-- Todos autenticados podem ler (necessário para o frontend aplicar permissões)
CREATE POLICY "Authenticated can read role_permissions"
ON public.role_permissions FOR SELECT
TO authenticated
USING (true);

-- Apenas admin gerencia
CREATE POLICY "Admin can insert role_permissions"
ON public.role_permissions FOR INSERT
TO authenticated
WITH CHECK (is_admin(auth.uid()));

CREATE POLICY "Admin can update role_permissions"
ON public.role_permissions FOR UPDATE
TO authenticated
USING (is_admin(auth.uid()));

CREATE POLICY "Admin can delete role_permissions"
ON public.role_permissions FOR DELETE
TO authenticated
USING (is_admin(auth.uid()));

CREATE TRIGGER update_role_permissions_updated_at
BEFORE UPDATE ON public.role_permissions
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Seed com defaults baseados nas permissões atuais hardcoded
-- Sidebar controláveis: vendas, usuarios. Cards controláveis: kpis_comercial, kpis_financeiro
INSERT INTO public.role_permissions (role, sidebar_items, dashboard_cards) VALUES
  ('admin',      ARRAY['vendas','usuarios'], ARRAY['kpis_comercial','kpis_financeiro']),
  ('comercial',  ARRAY['vendas'],            ARRAY['kpis_comercial']),
  ('suporte',    ARRAY[]::TEXT[],            ARRAY['kpis_comercial']),
  ('financeiro', ARRAY[]::TEXT[],            ARRAY['kpis_financeiro']),
  ('rh',         ARRAY[]::TEXT[],            ARRAY[]::TEXT[]);