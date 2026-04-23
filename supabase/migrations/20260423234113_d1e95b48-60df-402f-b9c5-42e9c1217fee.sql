-- Tabela para armazenar projeções financeiras configuráveis por mês
CREATE TABLE IF NOT EXISTS public.financeiro_projecoes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year int NOT NULL,
  month int NOT NULL CHECK (month >= 1 AND month <= 12),
  projecao_faturamento numeric NOT NULL DEFAULT 0,
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (year, month)
);

ALTER TABLE public.financeiro_projecoes ENABLE ROW LEVEL SECURITY;

-- Qualquer usuário autenticado pode ler
CREATE POLICY "Authenticated can read financeiro_projecoes"
ON public.financeiro_projecoes FOR SELECT
TO authenticated
USING (true);

-- Apenas admins ou role financeiro podem inserir/atualizar
CREATE POLICY "Admin/financeiro can insert financeiro_projecoes"
ON public.financeiro_projecoes FOR INSERT
TO authenticated
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = auth.uid()
      AND p.role IN ('admin'::app_role, 'financeiro'::app_role)
  )
);

CREATE POLICY "Admin/financeiro can update financeiro_projecoes"
ON public.financeiro_projecoes FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.user_id = auth.uid()
      AND p.role IN ('admin'::app_role, 'financeiro'::app_role)
  )
);

CREATE TRIGGER update_financeiro_projecoes_updated_at
BEFORE UPDATE ON public.financeiro_projecoes
FOR EACH ROW
EXECUTE FUNCTION public.update_updated_at_column();