
ALTER TABLE public.role_permissions
  ADD COLUMN IF NOT EXISTS hidden_tabs jsonb NOT NULL DEFAULT '{}'::jsonb;

UPDATE public.role_permissions
   SET sidebar_items = ARRAY['home','k2cob','k2talks'],
       dashboard_cards = ARRAY[]::text[],
       hidden_tabs = jsonb_build_object(
         'dashboard', jsonb_build_array('historico'),
         'k2cob',     jsonb_build_array('analytics'),
         'k2talks',   jsonb_build_array('dashboard','filas','personas','admin')
       )
 WHERE role = 'cobranca';
