
-- 1) Liberar leitura/edição da agenda para usuários comerciais (estava só admin/noc/supervisor)
CREATE POLICY "Comercial can read installation_contacts"
  ON public.installation_contacts FOR SELECT
  TO authenticated
  USING (has_role(auth.uid(), 'comercial'::app_role));

CREATE POLICY "Comercial can update installation_contacts"
  ON public.installation_contacts FOR UPDATE
  TO authenticated
  USING (has_role(auth.uid(), 'comercial'::app_role));

-- 2) Overrides por usuário (sidebar e permissões extras), para liberar CRM/Winback só para a Jennifer
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS extra_sidebar_items text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS extra_permissions text[] NOT NULL DEFAULT '{}';

UPDATE public.profiles
  SET extra_sidebar_items = ARRAY['crm']::text[],
      extra_permissions   = ARRAY['crm', 'crm_winback_only']::text[]
WHERE email = 'jennifer.feitosa@k2network.com.br';
