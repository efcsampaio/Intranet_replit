
-- 1) Adiciona campo de vínculo com o IXC
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS ixc_funcionario_id TEXT DEFAULT NULL;

COMMENT ON COLUMN public.profiles.ixc_funcionario_id IS
  'ID do funcionário correspondente na API do IXC (endpoint /funcionario). Usado para filtrar vendas por vendedor no painel comercial.';

-- 2) Admin pode ver todos os perfis
CREATE POLICY "Admin can view all profiles"
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (public.is_admin(auth.uid()));

-- 3) Admin pode atualizar qualquer perfil
CREATE POLICY "Admin can update any profile"
  ON public.profiles
  FOR UPDATE
  TO authenticated
  USING (public.is_admin(auth.uid()));
